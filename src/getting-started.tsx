import { useEffect, useRef } from 'react';

export function PlanIllustration() {
  return <div className="plan-illustration" aria-hidden="true">
    <div className="plan-label"><span>Juniper Court</span><span>Level 12</span></div>
    <div className="plan-corridor">Shared corridor</div>
    <div className="plan-units">
      <div><strong>1201</strong><span>Available</span></div>
      <div><strong>1202</strong><span>On hold</span></div>
      <div><strong>1203</strong><span>Sold</span></div>
    </div>
  </div>;
}

type Role = 'admin' | 'editor' | 'sales';

const studioSteps = [
  ['Set up a property', 'Use Set up project to add towers, levels, and flats. Upload a site render or floor plan to a scene.'],
  ['Make the plans interactive', 'Draw outlines over the image and link each one to a tower, floor, or flat. Update availability in Apartment inventory.'],
  ['Share the visitor tour', 'Use Preview project to check the buyer view. When it is ready, enable Publish tour in Project settings.'],
  ['Review sales requests', 'Assign a Sales account through Team access. Use Block Now forms to review requests and approve a block.'],
];

const salesSteps = [
  ['Open an assigned project', 'Choose a project from the sidebar to see its towers and inventory.'],
  ['Request a block', 'Select an available flat and choose Block now. The studio records your attribution when you submit the buyer details.'],
  ['Check the decision', 'Review your requests in the Sales desk. An administrator confirms the block and updates availability.'],
];

export function GettingStarted({ role, onClose, onDemo, demoBusy, error }: {
  role: Role; onClose(): void; onDemo(): void; demoBusy: boolean; error: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);
  const steps = role === 'sales' ? salesSteps : role === 'editor' ? studioSteps.slice(0, 3) : studioSteps;

  return <dialog ref={dialog} className="studio-guide" aria-labelledby="guide-title"
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="guide-heading">
      <h2 id="guide-title">Getting started with FlatMap</h2>
      <button type="button" onClick={onClose} aria-label="Close guide">Close</button>
    </header>
    <p>{role === 'sales' ? 'Find available flats and follow your sales requests.' :
      'Turn property plans into a tour and keep the availability on those plans in sync with inventory.'}</p>
    <ol className="guide-steps">{steps.map(([title, description]) =>
      <li key={title}><div><strong>{title}</strong><p>{description}</p></div></li>)}</ol>
    {error && <p role="alert">{error}</p>}
    {role === 'admin' && <button type="button" className="primary" disabled={demoBusy} onClick={onDemo}>
      {demoBusy ? 'Opening sample…' : 'Open sample project'}
    </button>}
  </dialog>;
}
