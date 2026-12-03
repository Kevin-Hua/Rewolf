import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Bus, Metro, Rail } from './client/Transit';
import { RainPage } from './client/Rain';
import './styles.css';

const themes = [
  ['t1', 'Midnight Ember'], ['t2', 'Charcoal Amber'], ['t3', 'Deep Ocean'], ['t4', 'Slate Frost'],
  ['t5', 'Dawn Sand'], ['t6', 'Cream Paper'], ['t7', 'Sky Mist'], ['t8', 'Arctic Snow'],
] as const;
type Theme = typeof themes[number][0];
type Page = 'home' | 'tdx' | 'cwa';

function getPage(): Page {
  const path = location.pathname.replace(/\/+$/, '');
  return path === '/tdx' ? 'tdx' : path === '/cwa' ? 'cwa' : 'home';
}

function App() {
  const [page, setPage] = useState<Page>(getPage);
  const [tab, setTab] = useState<'rail' | 'bus' | 'metro'>('rail');
  const [storageError, setStorageError] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('rewolf-theme');
      return themes.find(item => item[0] === saved)?.[0] ?? 't3';
    } catch { return 't3'; }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('rewolf-theme', theme);
      setStorageError(false);
    } catch { setStorageError(true); }
  }, [theme]);
  useEffect(() => {
    const handler = () => setPage(getPage());
    window.addEventListener('popstate', handler);
    return () => window.removeEventListener('popstate', handler);
  }, []);
  function navigate(next: Page) {
    history.pushState(null, '', next === 'home' ? '/' : `/${next}`);
    setPage(next);
    window.scrollTo(0, 0);
  }
  return <div className="app">
    <header className="header">
      <a href="/" className="brand" onClick={e => { e.preventDefault(); navigate('home'); }}>
        <img src="/rewolf-logo.png" alt="" /><span>REWOLF<small>PROJECTS</small></span>
      </a>
      <nav aria-label="主要導覽">
        <a href="/" aria-current={page === 'home' ? 'page' : undefined} onClick={e => { e.preventDefault(); navigate('home'); }}>首頁</a>
        <a href="/tdx" aria-current={page === 'tdx' ? 'page' : undefined} onClick={e => { e.preventDefault(); navigate('tdx'); }}>交通</a>
        <a href="/cwa" aria-current={page === 'cwa' ? 'page' : undefined} onClick={e => { e.preventDefault(); navigate('cwa'); }}>雨量</a>
        <a href="/knews">新聞</a>
      </nav>
      <label className="theme-picker">主題
        <select aria-label="選擇主題" value={theme} onChange={event => setTheme(event.target.value as Theme)}>
          {themes.map(([id, name]) => <option value={id} key={id}>{name}</option>)}
        </select>
      </label>
    </header>
    {storageError && <p className="notice error">瀏覽器無法保存主題偏好。</p>}
    <main>
      {page === 'home' && <section className="home">
        <div className="eyebrow">PERSONAL PROJECTS · TAIWAN</div>
        <h1>把資料變成<br /><span>日常的方向。</span></h1>
        <p className="lead">探索交通與天氣，在需要的時候找到清楚、實用的資訊。</p>
        <div className="project-grid">
          <a className="project-card" href="/tdx" onClick={e => { e.preventDefault(); navigate('tdx'); }}>
            <span className="card-icon" aria-hidden="true">↗</span><span className="eyebrow">TRANSPORT · TDX</span>
            <h2>交通查詢</h2><p>台鐵時刻、公車到站與捷運看板，搭配附近雨量觀測。</p><span className="card-link">探索交通 →</span>
          </a>
          <a className="project-card" href="/cwa" onClick={e => { e.preventDefault(); navigate('cwa'); }}>
            <span className="card-icon" aria-hidden="true">◉</span><span className="eyebrow">WEATHER · CWA</span>
            <h2>雨量觀測</h2><p>從中央氣象署自動雨量站查看近期與累積雨量。</p><span className="card-link">查看雨量 →</span>
          </a>
        </div>
      </section>}
      {page === 'tdx' && <section className="page">
        <div className="eyebrow">TDX · TRANSPORT</div><h1>交通查詢</h1>
        <p className="lead">選擇交通工具，查看班次與附近雨量。</p>
        <div className="tabs" role="group" aria-label="交通工具">
          {([['rail', '台鐵'], ['bus', '公車'], ['metro', '捷運']] as const).map(([id, label]) =>
            <button type="button" className={tab === id ? 'selected' : ''} aria-pressed={tab === id} key={id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        {tab === 'rail' ? <Rail /> : tab === 'bus' ? <Bus /> : <Metro />}
        <p className="footnote">交通資料來源：交通部 TDX；雨量資料來源：中央氣象署。實際營運資訊請以主管機關公告為準。</p>
      </section>}
      {page === 'cwa' && <RainPage />}
    </main>
    <footer><span>REWOLF PROJECTS</span><span>資料來源：TDX · CWA</span></footer>
  </div>;
}

const root = document.getElementById('root');
if (!root) throw new Error('找不到網站根節點');
createRoot(root).render(<App />);
