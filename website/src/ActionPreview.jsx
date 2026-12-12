import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { actions, plans, canSave, saveLimit, demoPath } from './actions.js';

function Demo({ action, videoRef }) {
  const [failed, setFailed] = useState(false);
  const path = demoPath(action);

  if (failed) return <p id="no-video" className="no-video" role="alert">演示片暂时无法播放，请点选动作重试</p>;
  if (!path) return <p id="no-video" className="no-video">这个动作暂无演示片</p>;

  return (
    <video ref={videoRef} id="action-video" width="1280" height="720" playsInline controls preload="none"
      poster={`${path}.webp`} src={`${path}.mp4`} aria-label={`${action.label}动作示例`} onError={() => setFailed(true)} />
  );
}

export function ActionPreview({ plan, onPlanChange }) {
  const [{ action, attempt }, setPreview] = useState({ action: actions[0], attempt: 0 });
  const video = useRef(null);
  const planLabel = plans.find(({ id }) => id === plan).label;

  function previewAction(nextAction) {
    video.current?.pause();
    // Mount the new clip before the browser's user gesture for playback ends.
    flushSync(() => setPreview(current => ({ action: nextAction, attempt: current.attempt + 1 })));
    video.current?.play().catch(() => { /* 原生控件仍可手动播放。 */ });
  }

  return (
    <section id="actions" aria-labelledby="actions-title">
      <div className="wrap">
        <div className="section-head section-head--split">
          <div><h2 id="actions-title">猫咪分身动作台</h2><p>选一个动作看看效果，再切换套餐，查看每只猫可保存哪些动作。</p></div>
        </div>
        <div className="grid fill action-layout">
          <div className="span-7 frame action-stage" data-visual="">
            <div className="frame__fx" data-fx="grain-gradient" data-fx-seed="309" data-fx-palette='{"bg":"#fff0dc","surface":"#ffdfb5","ink":"#321d13","muted":"#6c503f","accent":"#f89839"}' aria-hidden="true"></div>
            <div className="stage-top"><span>分身示例</span><strong id="action-name">{action.label}</strong></div>
            <p className="stage-status" id="action-status" role="status">
              {canSave(plan, action) ? `${planLabel}可保存「${action.label}」。` : `「${action.label}」为会员版可保存动作。`}
              {action.demo ? null : <span className="sr-only"> 这个动作暂无演示片。</span>}
            </p>
            <Demo key={attempt} action={action} videoRef={video} />
          </div>
          <div className="span-5 action-controls">
            <fieldset className="plan-switch">
              <legend>切换预览套餐</legend>
              <div className="segmented">
                {plans.map(({ id, label }) => (
                  <label key={id}><input type="radio" name="plan" id={`${id}-preview`} value={id} checked={plan === id} onChange={() => onPlanChange(id)} /><span>{label}</span></label>
                ))}
              </div>
            </fieldset>
            <div className="save-count"><p>每只猫可保存</p><strong><span id="plan-limit">{saveLimit(plan)}</span><span className="count-unit"> 个动作</span></strong></div>
            <ul className="action-list" aria-label="全部分身动作">
              {actions.map(item => (
                <li key={item.id}>
                  <button type="button" data-action={item.id} aria-pressed={action.id === item.id} onClick={() => previewAction(item)}>
                    {item.label} <span>{canSave(plan, item) ? '可保存' : '会员'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
