import { ListMusic } from 'lucide-react';

/** Uploaded photo if there is one, otherwise a 2×2 mosaic of the first tracks' artwork. */
export default function PlaylistCover({ cover, thumbs, className = '' }: { cover: string | null; thumbs: string[]; className?: string }) {
  if (cover) return <img referrerPolicy="no-referrer" src={cover} alt="" loading="lazy" className={`aspect-square w-full rounded-2xl object-cover ${className}`} />;
  if (thumbs.length >= 4)
    return (
      <div className={`grid aspect-square w-full grid-cols-2 overflow-hidden rounded-2xl ${className}`}>
        {thumbs.slice(0, 4).map((t) => (
          <img referrerPolicy="no-referrer" key={t} src={t} alt="" loading="lazy" className="h-full w-full object-cover" />
        ))}
      </div>
    );
  if (thumbs[0]) return <img referrerPolicy="no-referrer" src={thumbs[0]} alt="" loading="lazy" className={`aspect-square w-full rounded-2xl object-cover ${className}`} />;
  return (
    <div className={`grid aspect-square w-full place-items-center rounded-2xl bg-raise text-faint ${className}`}>
      <ListMusic className="h-1/3 w-1/3" />
    </div>
  );
}
