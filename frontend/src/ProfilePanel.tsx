import {useState} from 'react'
import {Download,FileUp,Play} from 'lucide-react'
import {time} from './Interview'
import type {CommunicationProfile,ProfileSnapshot} from './generated-types'
import {validate} from './report'
import {comparable} from './profile'
import './profile.css'

export function ProfilePanel({profile:p,seek,go,setEarlier}:{profile:CommunicationProfile;seek:(t:number)=>void
  go:(id:string)=>void;setEarlier:(items:ProfileSnapshot[])=>void}){
  const [error,setError]=useState('')
  const snap=p.snapshot,prior=p.earlier||[]
  async function compare(files:File[]){
    if(!files.length)return
    setError('')
    try{
      if(prior.length+files.length>5)throw Error('Choose up to five earlier reports in total.')
      const next=[...prior]
      for(const file of files){
        if(file.size>5_000_000)throw Error('Choose a report under 5 MB.')
        const report=await validate(JSON.parse(await file.text()))
        const row=report.profile?.snapshot
        if(!row)throw Error('This older report has no profile. Export it again from an analyzed recording.')
        if(next.some(r=>r.generated_at===row.generated_at))throw Error('This report has already been imported.')
        next.push(row)
      }
      setEarlier(next)
    }catch(e){setError(e instanceof Error?e.message:'Unable to import the report.')}
  }
  const notes=(title:string,items:string[])=><div><h3>{title}</h3>
    {items.length?<ul>{items.map((v,i)=><li key={i}>{v}</li>)}</ul>:<small>No supported findings in this category.</small>}</div>
  return <section className="review bp">
    <div className="bar"><h2>Behavioral &amp; communication profile</h2>
      <button className="outline" onClick={()=>go('export')}><Download/> Export PDF or JSON</button></div>
    <small>{p.speaker&&p.speaker+' · user-supplied name · '}{snap.scope} · {snap.language} · {time(snap.duration)}</small>
    <div className="bp-stats">
      <div><small>{snap.basis}</small><strong>{snap.score==null?'Insufficient data':snap.score+' / 100'}</strong><small>{snap.rated_weight}% of rubric used</small></div>
      <div><small>Recording pace</small><strong>{snap.pace==null?'—':snap.pace+' wpm'}</strong></div>
      <div><small>Pauses / min</small><strong>{snap.pauses_min??'—'}</strong></div>
      <div><small>Near camera</small><strong>{snap.camera==null?'—':Math.round(snap.camera*100)+'%'}</strong><small>Approximate</small></div>
    </div>
    <p>Speaking scores use the stated selection. Audio and visual observations cover the recording. The face tracker cannot verify who is speaking or establish personality, emotion or truthfulness.</p>
    {(snap.version==='1.0'||snap.version==='1.1')&&p.movements.length>0&&<details>
      <summary>How reliable are these face measurements?</summary>
      <p>In a local check of four recordings, the analyzer counted foreground faces correctly at 43 of 50 additional timestamps. It missed faces in side views and walking shots. The same videos were used during tuning.</p>
      {snap.version==='1.0'?<p>In one staged clip, movement intervals overlapped 6 of 6 labeled lip corner raises, 3 of 6 brow lowerings and 0 of 3 eyelid closures. These are spot checks. Replay the video before interpreting an interval. The checks do not measure eye contact or speaking quality.</p>:
      <p>Eyelid closures were labeled frame by frame. Version 1.1 found 19 of 19 in a staged development clip with no extra intervals. In a podium speech held out from tuning, it found 12 of 12 with one extra, a half closure. In the staged clip it overlapped 6 of 6 labeled brow lowerings and 6 of 6 lip corner raises. Brow raise and eye direction have no reference labels. These are checks on two people. Replay the video before interpreting an interval.</p>}
    </details>}
    {notes('What the recording shows',p.observations)}
    <div className="bp-columns">{notes('Strengths',p.strengths)}{notes('Review next',p.review)}</div>
    <h3>Key moments</h3>
    {p.moments.length?p.moments.map((m,i)=><button key={i} className="bp-moment" onClick={()=>seek(m.start_sec)}>
      <span><Play/>{time(m.start_sec)}</span><b>{m.label}</b><span>{m.detail}</span></button>):<small>No reliable timestamps available.</small>}
    <div className="bar"><h3>Compare recordings</h3><label className="outline ov-file"><FileUp/> Add earlier JSON
      <input type="file" multiple accept=".json,application/json" onChange={e=>{void compare(Array.from(e.target.files||[]));e.target.value=''}}/></label></div>
    <small>Choose up to five reports for the same speaker. Identity is not matched automatically. Only snapshot metrics and settings are added to this export.</small>
    {error&&<p role="alert">{error}</p>}
    {!!prior.length&&<><div className="lv-table"><table className="dl-table"><thead><tr><th>Report</th><th>Language</th><th>Pace</th><th>Pauses/min</th><th>Near camera</th><th>Score</th></tr></thead>
      <tbody>{[...prior,snap].map((r,i)=><tr key={i}><td>{r===snap?'Current':r.generated_at.slice(0,16)}</td>
        <td>{r.language}</td><td>{r.pace??'—'}</td><td>{r.pauses_min??'—'}</td><td>{r.camera==null?'—':Math.round(100*r.camera)+'%'}</td>
        <td>{comparable(r,snap)?r.score??'—':'Not comparable'}</td></tr>)}</tbody></table></div>
      <small>Compare similar settings and prompts. Scores are hidden when the mode, language, score basis, scope, weight or measurement version differs.</small>
      <button className="ov-link" onClick={()=>setEarlier([])}>Clear comparisons</button></>}
  </section>
}
