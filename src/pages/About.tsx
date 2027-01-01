import { Link } from 'react-router-dom';
import { Bot, ChevronRight, Disc3, ListChecks, Newspaper, NotebookPen, ScanText, Star, User, Users } from 'lucide-react';
import { emblemSrc } from '../components/Logo';
import { APP_VERSION } from '../lib/native';
import { TopBar } from '../components/ui';

/** Who makes Plee Music, and where what it shows comes from. */
const card = 'glass-soft rounded-3xl p-4 sm:p-5';
const MAKERS = [
  { icon: User, name: 'Nguyên', role: 'Creator', about: 'Plee Music is his: the idea, what the app does and how it looks, and every decision about what goes in and what comes out.' },
  { icon: Bot, name: 'Design Arena Agent', role: 'AI assistant · the code', about: 'An AI assistant. It wrote and tested the code of the app and of its Android version, to Nguyên’s direction, one request at a time.' },
];
const FROM: [string, string][] = [
  ['Music', 'Audiomack’s catalogue, with SoundCloud and a lossless server of your own as add-ons, and radio stations from Radio Browser. Music videos are YouTube’s, shown in YouTube’s own player.'],
  ['Lyrics', 'LyricsPlus, BetterLyrics, LRCLIB and Lyrics.ovh. The lyric analysis is worked out on your device from those.'],
  ['Charts, news and ratings', 'Billboard’s charts and its news feed; Genius’s articles as Google News lists them (every headline opens on the site that wrote it); ratings from Musicboard.'],
  ['Extensions', 'Each one is written again for this player after a project published on GitHub, and names it.'],
];

/** What came with this version: shown under the name, so that an update says what it brought. */
const NEW: [string, string][] = [
  ['Pleeterest', 'Pictures from Pinterest’s public profiles and boards: sorted by topic or mixed, with search, like, save and download. After you look at a picture it suggests others like it, and the home page suggests more from what you have opened; all of that is worked out on your device.'],
  ['Words, questions, dubbing', 'In Pleetube: a transcript in which every word goes to its moment, and subtitles under the video that light up word by word. Ask a video a question and get the passages that answer it, with their times. Comments can be read best first, by topic, as questions or by the moments they point at, with spam set aside. A dub spoken from translated subtitles when a video has none of its own. Shorts no longer run out.'],
  ['MacBook lyrics; Pleeterest without an end', 'A new player style: Apple Music as it is on a Mac with the lyrics open. In Pleeterest a search or a topic no longer stops at fifty pictures: more come as you scroll.'],
  ['A hundred extensions', 'A hundred small things to switch on, made for this app: forty for Pleetube, twenty-five for Pleeterest, twenty for Plee and fifteen that tie the three together. They are on the Extensions page.'],
  ['Plee Bridge', 'A browser extension for Chrome and its relatives. With it Pleetube asks for videos from your own browser and plays them in its own player, with every tool. Without it videos play behind Pleetube’s own controls. Pleetube no longer uses Invidious.'],
  ['Everywhere, boards, chapters', 'One search for songs, videos and pictures. Boards of your own in Pleeterest. Chapters on a video’s page, read from its description. And the app opens sooner: Pleetube and Pleeterest are fetched when you first go to them, and long lists are drawn as you scroll.'],
  ['Pleetube, yours to steer', 'Pleetube’s source is now Invidious. Its For you row is three piles you mix with sliders, and every video says which pile it is from. It can tell you when you have watched many in a row on one thing, hide Shorts, show a frame in place of a thumbnail and calm shouting titles. The player has speed in steps of 0.05, frame by frame, zoom, audio only, a sleep timer and volume levelling; SponsorBlock skips the kinds of part you choose. Notes on moments, a transcript you can search, playlists, a queue, a focus mode, and your data as a file (encrypted if you like). The watch page is laid out in glass, as YouTube’s is.'],
  ['The player', 'The Flagship player is laid out as Apple Music’s: what you are hearing under the bar, three buttons at the foot, and lyrics that take the whole screen while you read them.'],
  ['Top 100 features', 'A hundred features a music player can have, the open-source work each could be built on, and where Plee Music stands on every one: built, partly, not yet, or out of a web app’s reach.'],
  ['LRC editor', 'Time a song’s lyrics yourself: press Space as each line starts. The timing is kept for that song and can be saved as an .lrc file.'],
  ['Lyric cards', 'Pick up to five lines of a song and a look, and save or share them as a picture.'],
  ['Export', 'Any album or playlist can be saved as an M3U8, XSPF or JSPF file, or printed (or saved as a PDF) as a track sheet.'],
  ['Following', 'Follow an artist from their page. The Following page lists them, plays a mix of them, and shows what they have brought out this year and last; so does a row on the Home page.'],
  ['Because you played…', 'A row on the Home page of songs that go with the last one you played.'],
  ['Listening diary', 'What this device has played, day by day, with the time of each play and a week of bars. Any day can be played again in the order you heard it.'],
  ['Extensions about sources', 'Audiomack Charts, Audiomack Trending Playlists, Audiomack Embed and Switch Source, under Add-ons and extensions.'],
  ['Ratings', 'Albums and songs show what Musicboard’s members make of them, out of five, beside the stars you give them yourself. Your ratings are listed under My Ratings in the Library.'],
  ['Seven DJ effects', 'Echo, Flanger, Phaser, Gate, Crush, Scratch and Brake, with a filter knob: under Sound, in the player.'],
  ['The Replay collection', 'Playlists made from when and how often you played things (On Repeat, Discoveries, After Dark, First Light, Rewind and more), each with a cover drawn for it.'],
  ['Eight more sound mods', 'Daycore, Sped Up, Lo-fi, Vaporwave, Party, Concert Hall, Underwater and Old Radio join Slowed + Reverb, Nightcore, 8D, Reverb and Spatial.'],
  ['Guess the Song and Remixy', 'Four levels, a streak bonus, 50:50 and a best score in Guess the Song; in Remixy, change one half of a pair and go back to the pairs you made lately.'],
];

export default function AboutPage() {
  return (
    <>
      <TopBar kicker="Library" title="About" />
      <section className={`${card} mb-4 flex flex-col items-center px-6 py-8 text-center`} aria-label="Plee Music">
        <img src={emblemSrc()} alt="" width={96} height={96} className="h-24 w-24" />
        <h2 className="mt-4 font-display text-3xl font-extrabold tracking-tight">Plee Music</h2>
        <p className="mt-1 font-mono text-[13px] text-dim">Version {APP_VERSION}</p>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-dim">A music player for the web and for Android: songs, lyrics that follow the singing, music videos, mixes, charts and news, in a player you can restyle.</p>
      </section>

      <h2 className="mb-3 mt-7 font-display text-xl font-extrabold tracking-tight">New in version {APP_VERSION.split('.')[0]}</h2>
      <dl className={`${card} space-y-3.5`} aria-label="What is new">
        {NEW.map(([what, how]) => (
          <div key={what}>
            <dt className="text-[15px] font-extrabold">{what}</dt>
            <dd className="text-[14px] leading-snug text-dim">{how}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mb-3 mt-7 font-display text-xl font-extrabold tracking-tight">Made by</h2>
      <ul className="grid gap-3 sm:grid-cols-2" aria-label="Who makes Plee Music">
        {MAKERS.map((m) => (
          <li key={m.name} className={`${card} flex items-start gap-3.5`}>
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-art/25 text-art">
              <m.icon className="h-6 w-6" />
            </span>
            <div className="min-w-0">
              <p className="text-[18px] font-extrabold leading-tight">{m.name}</p>
              <p className="text-[12px] font-bold uppercase tracking-[0.1em] text-dim">{m.role}</p>
              <p className="mt-1.5 text-[14px] leading-snug text-dim">{m.about}</p>
            </div>
          </li>
        ))}
      </ul>

      <h2 className="mb-3 mt-8 font-display text-xl font-extrabold tracking-tight">Where it all comes from</h2>
      <dl className={`${card} space-y-3.5`}>
        {FROM.map(([what, where]) => (
          <div key={what}>
            <dt className="text-[15px] font-extrabold">{what}</dt>
            <dd className="text-[14px] leading-snug text-dim">{where}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 max-w-2xl text-[13px] leading-relaxed text-faint">Plee Music is an independent project. It is not made by, or connected with, any of the services named here; their names and marks are theirs.</p>

      <ul className="mt-7">
        {[
          { to: '/top100', icon: ListChecks, label: 'Top 100 Features' },
          { to: '/replay', icon: Disc3, label: 'Replay' },
          { to: '/ratings', icon: Star, label: 'My Ratings' },
          { to: '/following', icon: Users, label: 'Following' },
          { to: '/diary', icon: NotebookPen, label: 'Listening Diary' },
          { to: '/news', icon: Newspaper, label: 'Music News' },
          { to: '/lyric-analysis', icon: ScanText, label: 'Lyric Analysis' },
        ].map((r) => (
          <li key={r.to} className="border-b border-white/[0.09] last:border-0">
            <Link to={r.to} className="flex items-center gap-4 py-4 text-[17px] transition hover:text-white/75">
              <r.icon className="h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1">{r.label}</span>
              <ChevronRight className="h-5 w-5 shrink-0 text-faint" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
