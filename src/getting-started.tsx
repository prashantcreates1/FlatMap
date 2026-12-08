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
  ['Build the opening', 'Start in Tour setup. Order the visitor scenes and upload the opening image, video, or location map.'],
  ['Show what makes it stand out', 'Draw and animate roads in the Scene editor. Use the map library for landmark categories, photo markers, and project highlights. Organize project images in Visitor gallery and panels.'],
  ['Guide buyers from tower to flat', 'Upload tower renders in order so visitors can rotate through them. Link floors and flats to outlines, update availability, and preview the tour before publishing in Project settings.'],
  ['Follow the sales handoff', 'Assign sales staff through Team access. Their tour links attach their sales ID to enquiries. Use Block Now forms to find requests by ID and approve blocks.'],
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
      'Build a property presentation, guide buyers to specific flats, and follow their enquiries through approval.'}</p>
    <ol className="guide-steps">{steps.map(([title, description]) =>
      <li key={title}><div><strong>{title}</strong><p>{description}</p></div></li>)}</ol>
    {error && <p role="alert">{error}</p>}
    {role === 'admin' && <button type="button" className="primary" disabled={demoBusy} onClick={onDemo}>
      {demoBusy ? 'Opening sample…' : 'Open sample project'}
    </button>}
  </dialog>;
}
