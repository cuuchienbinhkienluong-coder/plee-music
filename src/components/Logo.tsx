
/* eslint-disable react-refresh/only-export-components */
/**
 * The Plee Music logo. The wordmark is drawn as a mask, so it takes the colour of the text around it in either theme,
 * with a glass sheen (see .logo-glass). `mark` puts the liquid-glass emblem (the app's icon) in front of it.
 */
/** The emblem: the app's icon. */
export const emblemSrc = () => '/plee-192.png';

export default function Logo({ className = 'h-9', mark }: { className?: string; mark?: boolean }) {
  // A colour asked for by whoever shows it belongs to the wordmark itself; where it sits belongs to the frame round it.
  const all = className.split(' ');
  const tint = all.filter((c) => /^!?bg-/.test(c)).join(' ');
  const word = (
    <span role="img" aria-label="Plee Music" className={`logo-glass block shrink-0 ${all.filter((c) => !/^!?bg-/.test(c)).join(' ')}`} style={{ aspectRatio: '402 / 200' }}>
      <span className={`block h-full w-full bg-fg ${tint}`} style={{ WebkitMask: 'url(/logo-mark.png) center / contain no-repeat', mask: 'url(/logo-mark.png) center / contain no-repeat' }} />
    </span>
  );
  if (!mark) return word;
  // On a phone there is room for the emblem alone; the wordmark joins it from tablet width up.
  return (
    <span className="flex shrink-0 items-center gap-2.5">
      <img src={emblemSrc()} alt="Plee Music" width={44} height={44} className="logo-emblem h-10 w-10 shrink-0 sm:h-11 sm:w-11" />
      <span className="hidden sm:block" aria-hidden="true">
        {word}
      </span>
    </span>
  );
}
