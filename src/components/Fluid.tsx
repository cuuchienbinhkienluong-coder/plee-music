import { useState } from 'react';
import { sizedThumb } from '../lib/types';

/**
 * The fluid backdrop: the cover itself, four times over, each copy a soft disc turning slowly at its own speed, and
 * the whole of it blurred until only the cover's colours are left, flowing into one another. When the song changes
 * the new cover's colours melt in over the old ones. This is how Apple Music's player gets its moving background:
 * it is the artwork, so it always matches it.
 */
function Layer({ src, fresh }: { src: string; fresh?: boolean }) {
  // A small copy is all that is needed: it is blurred beyond recognition anyway.
  const small = sizedThumb(src, 200);
  return (
    <div className={`np-fluid ${fresh ? 'np-fluid-in' : ''}`}>
      {[0, 1, 2, 3].map((i) => (
        <img key={i} referrerPolicy="no-referrer" src={small} alt="" draggable={false} />
      ))}
    </div>
  );
}

export default function Fluid({ src }: { src: string }) {
  const [cur, setCur] = useState(src);
  const [old, setOld] = useState('');
  if (src !== cur) {
    setOld(cur);
    setCur(src);
  }
  return (
    <>
      {old && <Layer key={`old-${old}`} src={old} />}
      {cur && <Layer key={cur} src={cur} fresh={!!old} />}
    </>
  );
}
