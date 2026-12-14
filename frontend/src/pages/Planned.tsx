// Shown for modules whose backend is scheduled for a later phase. Deliberately no mock data:
// the approved design for every module is in preview/preview.html.
export default function Planned({ title, phase }: { title: string; phase: string }) {
  const preview = import.meta.env.VITE_PREVIEW_URL as string | undefined;
  return (
    <>
      <div className="ph"><div><h1>{title}</h1><p>{phase ? `Scheduled for ${phase} of the SampBuzz build plan.` : 'This page does not exist.'}</p></div></div>
      {phase && <div className="empty">This module is not live yet, so it shows no data. The approved design is in the SampBuzz preview{preview ? <> — <a href={preview} target="_blank" rel="noreferrer">open preview</a></> : ' (preview/preview.html)'}.</div>}
    </>
  );
}
