export interface Notes {steps?:string[]}

export function Review({question,notes,update}:{question:string;notes:Notes;update:(data:Notes)=>void}){
  const steps=notes.steps||[]
  return <section className="review">
    <h2>STAR self-review</h2><p>{question||'Listen to your answer and check each point you covered.'}</p>
    {['Situation — Did I give the context?','Task — Did I explain my responsibility?','Action — Did I describe what I did?','Result — Did I give a concrete outcome?'].map(step=>
      <label key={step}><input type="checkbox" checked={steps.includes(step)} onChange={e=>update({steps:e.target.checked?[...steps,step]:steps.filter(s=>s!==step)})}/>{step}</label>)}
    <small>{steps.length} of 4 included · For behavioral questions. Download JSON to keep these notes.</small>
  </section>
}
