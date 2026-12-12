import { useState } from 'react';
import { flushSync } from 'react-dom';
import { ActionPreview } from './ActionPreview.jsx';
import { actions, plans, baseActions, memberActions, saveLimit } from './actions.js';

function Header() {
  return (
    <header className="nav">
      <div className="wrap nav__bar">
        <a className="skip-link" href="#top">跳到主要内容</a>
        <a className="nav__logo" href="#top"><img src="assets/rongxing/logo.webp" alt="" width="36" height="36" />绒星</a>
        <nav className="nav__links" id="site-nav" aria-label="主导航">
          <div className="nav__item"><a className="nav__link" href="#actions">数字分身</a></div>
          <div className="nav__item"><a className="nav__link" href="#care">健康与陪伴</a></div>
          <div className="nav__item"><a className="nav__link" href="#plans">订阅方案</a></div>
        </nav>
        <div className="nav__actions"><a className="btn btn--primary" href="#actions">试玩分身动作</a></div>
        <button className="nav__toggle" type="button" aria-expanded="false" aria-controls="site-nav" aria-label="菜单"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h14M3 14h14" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg></button>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="hero hero--split" aria-labelledby="hero-title" data-enter>
      <div className="wrap"><div className="hero-text grid hero__grid">
        <div className="hero__text span-5">
          <p className="hero__kicker"><span className="dot" aria-hidden="true"></span>绒星 · RONGXING</p>
          <h1 id="hero-title">猫咪健康记录<br />与陪伴 App</h1>
          <p className="hero__lead">记下猫咪的饮食与体重，遇到异常做个健康初筛。还可以用它自己的照片，生成数字分身。</p>
          <div className="btn-row"><a className="btn btn--primary" href="#actions">试玩分身动作</a><a className="btn btn--secondary" href="#plans">对比订阅方案</a></div>
          <p className="hero-note">{actions.length} 种专属动作，从待机到舔毛</p>
        </div>
        <div className="hero__media span-6 start-7 hero-board">
          <div className="hero-board__index" aria-hidden="true"><span>RONGXING / APP</span><span>01</span></div>
          <div className="hero-art" aria-hidden="true"><img src="assets/rongxing/cat.webp" alt="" width="234" height="282" fetchPriority="high" /></div>
          <div className="app-frame phone"><img src="assets/rongxing/home.webp" alt="绒星 App 首页：猫咪分身、健康状况、饮食和体重记录入口" width="559" height="1184" fetchPriority="high" data-source="绒星 Figma" data-subject="App 界面" /></div>
          <span className="hero-spark" aria-hidden="true">✦</span>
        </div>
      </div></div>
    </section>
  );
}

function Care() {
  return (
    <section id="care" className="care-band" data-moment="iris-opens" data-moment-opts='{"from":"base"}' aria-labelledby="care-title">
      <div className="wrap">
        <div className="section-head section-head--split"><div><h2 id="care-title">猫咪的健康与日常</h2><p>平时记下饮食和体重；发现变化时，按症状做初筛。</p></div></div>
        <div className="grid fill care-grid">
          <article className="span-6 care-story">
            <div><h3>健康初筛</h3><p>根据猫咪的症状获得下一步建议。遇到红线症状，绒星会直接提示就医。</p></div>
            <div className="care-screen"><img src="assets/rongxing/health.webp" alt="绒星健康初筛界面：选择猫咪并开始填写症状" loading="lazy" width="560" height="1184" data-source="绒星 Figma" data-subject="App 界面" /></div>
          </article>
          <article className="span-6 care-story">
            <div><h3>猫咪陪伴聊天</h3><p>每只猫有自己的聊天会话。分身可以用动作回应，健康内容仅供参考。</p></div>
            <div className="care-screen"><img src="assets/rongxing/chat.webp" alt="绒星聊聊界面：为选中的猫咪打开独立聊天会话" loading="lazy" width="560" height="1184" data-source="绒星 Figma" data-subject="App 界面" /></div>
          </article>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="footer closing" aria-labelledby="footer-title">
      <div className="wrap">
        <div className="closing__cta close--word">
          <div className="section-head section-head--split"><h2 id="footer-title">猫咪的专属分身</h2><a className="btn btn--primary" href="#actions">试玩分身动作</a></div>
          <p className="close-brand" aria-hidden="true">绒星</p>
        </div>
        <div className="closing__links">
          <div className="footer-directory"><span>RONGXING / 绒星</span><nav aria-label="页尾导航"><a className="link" href="#care">健康与陪伴</a><a className="link" href="#plans">订阅方案</a></nav></div>
          <div className="footer__legal"><span>绒星 · 猫咪健康记录与陪伴 App</span></div>
        </div>
      </div>
    </footer>
  );
}

function Plans({ onSelect }) {
  return (
    <section id="plans" aria-labelledby="plans-title">
      <div className="wrap grid pricing">
        <div className="span-4 pricing-copy section-head">
          <h2 id="plans-title">订阅方案</h2>
          <p>两档都有猫咪档案、饮食与体重记录和健康初筛。</p>
          <svg className="slot-figure" viewBox="0 0 216 64" role="img" aria-label={`${actions.length} 个动作保存位：${baseActions.length} 个基础位和 ${memberActions.length} 个会员位`}>
            {actions.map(({ id, free }, index) => (
              <rect key={id} width="20" height="20" rx="5" x={index * 24} y="22" fill={free ? '#a34400' : '#f3d5ba'} stroke={free ? undefined : '#ad7852'} />
            ))}
          </svg>
          <p className="policy-note">红线就医提醒不设付费门槛。健康初筛不替代兽医诊断。</p>
        </div>
        {plans.map(({ id, label }) => {
          const featured = id === 'pro';
          return (
            <article key={id} className={`span-4 card card--plan plan-card${featured ? ' is-featured' : ''}`}>
              <h3>{label}</h3>
              <p className="plan-count"><strong>{saveLimit(id)}</strong> <span>个动作 / 每只猫</span></p>
              <p className="plan-actions">{featured ? `基础动作，加上${memberActions.map(action => action.label).join('、')}。` : `基础动作：${baseActions.map(action => action.label).join('、')}`}</p>
              <a className={`btn btn--${featured ? 'primary' : 'secondary'}`} href={`#${id}-preview`} onClick={event => onSelect(event, id)}>预览{label}</a>
            </article>
          );
        })}
        <p className="plan-foot span-12">两档都用自家猫咪的照片生成。保存位与每日生成次数分开计算。预览不会开通会员或收费。</p>
      </div>
    </section>
  );
}

export default function App() {
  const [plan, setPlan] = useState(() => location.hash === '#pro-preview' ? 'pro' : 'free');

  function previewPlan(event, id) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    flushSync(() => setPlan(id));
    document.getElementById(`${id}-preview`).focus({ preventScroll: true });
  }

  return (
    <>
      <Header />
      <main id="top" tabIndex={-1}>
        <Hero />
        <ActionPreview plan={plan} onPlanChange={setPlan} />
        <Care />
        <Plans onSelect={previewPlan} />
      </main>
      <Footer />
    </>
  );
}
