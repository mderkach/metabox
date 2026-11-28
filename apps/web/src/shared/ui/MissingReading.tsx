export function MissingReading({ reason }: { reason: string }) {
  return (
    <>
      <span aria-hidden='true'>—</span>
      <span className='sr-only'>{reason}</span>
    </>
  );
}
