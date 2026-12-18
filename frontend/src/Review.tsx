import type {Item} from './presets'

export interface Notes {steps?:string[]}

/** Self-review checklist for the selected preset (STAR for behavioral interviews). */
export function Review({question,notes,update,items,title}:{question:string;notes:Notes;update:(data:Notes)=>void;items:Item[];title:string}){
  const steps=notes.steps||[]
  const done=items.filter(([label])=>steps.includes(label)).length
  return <section className="review">
    <h2>{title}</h2><p>{question||'Listen to your answer and check each point you covered.'}</p>
    {items.map(([label,hint])=>
      <label key={label}><input type="checkbox" checked={steps.includes(label)} onChange={e=>update({steps:e.target.checked?[...steps,label]:steps.filter(s=>s!==label)})}/><b>{label}</b>&nbsp;— {hint}</label>)}
    <small>{done} of {items.length} included · Your own checks feed the practice plan and the report.</small>
  </section>
}
