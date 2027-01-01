import { lazy } from 'react';
import { initX100 } from './lib/x100';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import Shell from './components/Shell';
import Home from './pages/Home';
import Explore from './pages/Explore';
import Search from './pages/Search';
import ArtistPage from './pages/Artist';
import CollectionPage from './pages/Collection';
import Library from './pages/Library';
import PlaylistPage from './pages/Playlist';
import Remixy from './pages/Remixy';
import Versus from './pages/Versus';
import Login from './pages/Login';
import Device from './pages/Device';
import SmartPage from './pages/Smart';
import Radio from './pages/Radio';
import Replay from './pages/Replay';
import './lib/scrobble';
import MixPage from './pages/Mix';
import TrackPage from './pages/Track';
import ProfilePage from './pages/Profile';
import GeneratePage from './pages/Generate';
import ImportPage from './pages/Import';
import GuessPage from './pages/Guess';
import BillboardPage from './pages/Billboard';
import NewsPage from './pages/News';
import LyricAnalysisPage from './pages/LyricAnalysis';
import AboutPage from './pages/About';
import RatingsPage from './pages/Ratings';
import FollowingPage from './pages/Following';
import DiaryPage from './pages/Diary';
import RoadmapPage from './pages/Roadmap';
import LrcEditorPage from './pages/LrcEditor';
import LyricCardPage from './pages/LyricCard';
import YtMusicPage from './pages/YtMusic';
import ExtrasPage from './pages/Extras';
import AddonsPage from './pages/Addons';
import PodcastsPage, { PodcastPage } from './pages/Podcasts';
import { initPodcasts } from './lib/podcasts';
import { initExtensions } from './lib/extensions';
import { initFeatFx } from './lib/featfx';
import { initPlus } from './lib/plus';
import FeelPage, { MomentsPage } from './pages/Feel';

// Pleetube and Pleeterest are fetched when one of them is first gone to: Plee itself opens the sooner for it.
const tubePages = () => import('./pages/Tube');
const TubeHome = lazy(() => tubePages().then((m) => ({ default: m.TubeHome })));
const TubeSearch = lazy(() => tubePages().then((m) => ({ default: m.TubeSearch })));
const TubeChannel = lazy(() => tubePages().then((m) => ({ default: m.TubeChannel })));
const TubeHistory = lazy(() => tubePages().then((m) => ({ default: m.TubeHistory })));
const TubeSubs = lazy(() => tubePages().then((m) => ({ default: m.TubeSubs })));
const TubeWatch = lazy(() => import('./pages/TubeWatch'));
const TubeRecap = lazy(() => import('./pages/TubeExtras').then((m) => ({ default: m.TubeRecap })));
const TubeShorts = lazy(() => import('./pages/TubeExtras').then((m) => ({ default: m.TubeShorts })));
const pinPages = () => import('./pages/Pins');
const PinsHome = lazy(() => pinPages().then((m) => ({ default: m.PinsHome })));
const PinsSearch = lazy(() => pinPages().then((m) => ({ default: m.PinsSearch })));
const PinsSaved = lazy(() => pinPages().then((m) => ({ default: m.PinsSaved })));
const PinPage = lazy(() => pinPages().then((m) => ({ default: m.PinPage })));
const PinsProfile = lazy(() => pinPages().then((m) => ({ default: m.PinsProfile })));
const PinsBoards = lazy(() => pinPages().then((m) => ({ default: m.PinsBoards })));
const Everywhere = lazy(() => import('./pages/Everywhere'));
const ExtStore = lazy(() => import('./pages/ExtStore'));

initPodcasts();
initExtensions();
initX100();
initFeatFx();
initPlus();

export default function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route path="/" element={<Home />} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/mood/:params" element={<Explore />} />
            <Route path="/search" element={<Search />} />
            <Route path="/artist/:id" element={<ArtistPage />} />
            <Route path="/album/:id" element={<CollectionPage />} />
            <Route path="/playlist/:id" element={<CollectionPage />} />
            <Route path="/library" element={<Library />} />
            <Route path="/library/playlist/:id" element={<PlaylistPage />} />
            <Route path="/remixy" element={<Remixy />} />
            <Route path="/jam" element={<Navigate to="/remixy" replace />} />
            <Route path="/versus" element={<Versus />} />
            <Route path="/guess" element={<GuessPage />} />
            <Route path="/billboard" element={<BillboardPage />} />
            <Route path="/news" element={<NewsPage />} />
            <Route path="/lyric-analysis" element={<LyricAnalysisPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/ratings" element={<RatingsPage />} />
            <Route path="/following" element={<FollowingPage />} />
            <Route path="/diary" element={<DiaryPage />} />
            <Route path="/top100" element={<RoadmapPage />} />
            <Route path="/lrc-editor" element={<LrcEditorPage />} />
            <Route path="/lyric-card" element={<LyricCardPage />} />
            <Route path="/tube" element={<TubeHome />} />
            <Route path="/tube/search" element={<TubeSearch />} />
            <Route path="/tube/watch" element={<TubeWatch />} />
            <Route path="/tube/channel/:id" element={<TubeChannel />} />
            <Route path="/tube/history" element={<TubeHistory />} />
            <Route path="/tube/shorts" element={<TubeShorts />} />
            <Route path="/tube/recap" element={<TubeRecap />} />
            <Route path="/tube/subs" element={<TubeSubs />} />
            <Route path="/pins" element={<PinsHome />} />
            <Route path="/pins/search" element={<PinsSearch />} />
            <Route path="/pins/saved" element={<PinsSaved />} />
            <Route path="/pins/pin/:id" element={<PinPage />} />
            <Route path="/pins/user/:name" element={<PinsProfile />} />
            <Route path="/pins/board/:name/:board" element={<PinsProfile />} />
            <Route path="/pins/boards" element={<PinsBoards />} />
            <Route path="/everywhere" element={<Everywhere />} />
            <Route path="/extensions" element={<ExtStore />} />
            <Route path="/ytmusic" element={<YtMusicPage />} />
            <Route path="/extras" element={<ExtrasPage />} />
            <Route path="/addons" element={<AddonsPage />} />
            <Route path="/podcasts" element={<PodcastsPage />} />
            <Route path="/podcast" element={<PodcastPage />} />
            <Route path="/device" element={<Device />} />
            <Route path="/smart" element={<SmartPage />} />
            <Route path="/radio" element={<Radio />} />
            <Route path="/replay" element={<Replay />} />
            <Route path="/login" element={<Login />} />
            <Route path="/mix/:kind" element={<MixPage />} />
            <Route path="/track" element={<TrackPage />} />
            <Route path="/generate" element={<GeneratePage />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/feel" element={<FeelPage />} />
            <Route path="/moments" element={<MomentsPage />} />
            <Route path="/u/:id" element={<ProfilePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </AuthProvider>
  );
}
