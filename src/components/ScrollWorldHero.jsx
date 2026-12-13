import React, { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import './ScrollWorldHero.css';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
const lingerEase = (x, L) => {
  const l = clamp(L);
  const c = x - 0.5;
  return (1 - l) * x + l * (4 * c * c * c + 0.5);
};
const pad = (n) => String(n).padStart(2, '0');

function buildSegments(config) {
  const sections = config.sections || [];
  const connectors = config.connectors || [];
  const connectorsMobile = config.connectorsMobile || [];
  const diveW = config.diveScroll || 1.3;
  const connW = config.connScroll || 0.9;
  const segments = [];
  sections.forEach((s, i) => {
    segments.push({
      kind: 'dive', si: i, clip: s.clip, clipM: s.clipMobile, still: s.still,
      accent: s.accent, w: s.scroll || diveW, linger: s.linger || 0,
    });
    if (i < sections.length - 1 && connectors[i]) {
      segments.push({
        kind: 'conn', si: i, clip: connectors[i], clipM: connectorsMobile[i],
        still: sections[i + 1].still, accent: sections[i + 1].accent, w: connW, linger: 0,
      });
    }
  });
  return segments;
}

function CtaButtons({ cta, onPrimaryCta }) {
  const render = (btn, variant) => {
    if (!btn) return null;
    const cls = `swh-btn swh-btn--${variant}`;
    if (btn.action === 'form') {
      return <button type="button" className={cls} onClick={onPrimaryCta}>{btn.label}</button>;
    }
    if (btn.href && btn.href.startsWith('/')) {
      return <Link className={cls} to={btn.href}>{btn.label}</Link>;
    }
    return <a className={cls} href={btn.href || '#'}>{btn.label}</a>;
  };
  return (
    <div className="swh-copy__cta">
      {render(cta.primary, 'primary')}
      {render(cta.secondary, 'ghost')}
    </div>
  );
}

const ScrollWorldHero = ({ config, onPrimaryCta, fallback = null }) => {
  const sections = useMemo(() => config?.sections || [], [config]);
  const segments = useMemo(() => (config ? buildSegments(config) : []), [config]);
  const rootRef = useRef(null);
  const sceneRefs = useRef([]);
  const copyRefs = useRef([]);
  const dotRefs = useRef([]);
  const barRef = useRef(null);
  const hintRef = useRef(null);
  const jumpRef = useRef(() => {});

  const enabled = Boolean(config?.enabled !== false && sections.length);

  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return undefined;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    const smallMQ = window.matchMedia('(max-width: 860px)');
    const isMobile = () => coarse || smallMQ.matches;
    const saveData = Boolean(navigator.connection && navigator.connection.saveData);
    const skipClips = reduce || saveData;
    const crossfade = config.crossfade != null ? config.crossfade : 0.12;
    const controller = new AbortController();
    const objectUrls = [];
    const N = sections.length;

    const segs = segments.map((s, i) => {
      const el = sceneRefs.current[i];
      return {
        ...s, el, img: el ? el.querySelector('img') : null, video: null,
        loading: false, ready: false, cur: 0, target: 0, visible: false, start: 0, end: 0,
      };
    });
    const sectionSeg = sections.map((_, i) => segs.find((s) => s.kind === 'dive' && s.si === i));

    let vh = window.innerHeight;
    let laidOutW = window.innerWidth;
    let totalW = 0;
    let activeIndex = -1;
    let ticking = false;
    let rafId = 0;
    let stopped = false;
    let userReady = false;

    const scrolled = () => -root.getBoundingClientRect().top;

    function layout() {
      vh = window.innerHeight;
      laidOutW = window.innerWidth;
      let off = 0;
      segs.forEach((s) => {
        s.start = off * vh;
        off += s.w;
        s.end = off * vh;
      });
      totalW = off;
      root.style.height = `${totalW * vh + vh}px`;
      read();
    }

    function primeVideo(v) {
      if (!isMobile() || !v) return;
      try {
        const p = v.play();
        if (p && p.then) p.then(() => v.pause()).catch(() => {});
      } catch (e) { /* autoplay blocked */ }
    }

    function loadClip(s) {
      if (skipClips || s.loading || !s.clip || !s.el) return;
      s.loading = true;
      const url = isMobile() && s.clipM ? s.clipM : s.clip;
      fetch(url, { signal: controller.signal })
        .then((r) => {
          // SPA rewrites answer missing clips with index.html (200), so check the type too.
          const type = r.headers.get('content-type') || '';
          return r.ok && type.startsWith('video/') ? r.blob() : Promise.reject(new Error(String(r.status)));
        })
        .then((blob) => {
          if (stopped) return;
          const v = document.createElement('video');
          v.className = 'swh-scene__video';
          v.muted = true;
          v.playsInline = true;
          v.preload = 'auto';
          v.setAttribute('muted', '');
          v.setAttribute('playsinline', '');
          v.setAttribute('aria-hidden', 'true');
          const objectUrl = URL.createObjectURL(blob);
          objectUrls.push(objectUrl);
          v.src = objectUrl;
          v.addEventListener('loadedmetadata', () => { s.ready = true; read(); });
          v.addEventListener('error', () => {
            s.ready = false;
            s.video = null;
            v.remove();
            s.el.classList.remove('has-clip');
          }, { once: true });
          v.addEventListener('seeked', () => s.el.classList.add('has-clip'), { once: true });
          v.addEventListener('loadeddata', () => {
            try { v.pause(); } catch (e) { /* noop */ }
            if (userReady) primeVideo(v);
          });
          s.el.appendChild(v);
          s.video = v;
        })
        .catch(() => { if (!stopped) s.loading = false; });
    }

    function read() {
      ticking = false;
      const y = scrolled();
      const fade = crossfade * vh;
      let ci = 0;
      for (let i = 0; i < segs.length; i += 1) if (y >= segs[i].start) ci = i;

      segs.forEach((s, i) => {
        if (!s.el) return;
        if (y > s.start - 1.6 * vh && y < s.end + 1.6 * vh) loadClip(s);
        const local = clamp((y - s.start) / (s.end - s.start));
        s.target = s.linger ? lingerEase(local, s.linger) : local;
        let outside = 0;
        if (y < s.start) outside = s.start - y;
        else if (y > s.end) outside = y - s.end;
        const op = smooth(1 - outside / fade);
        s.el.style.opacity = op;
        s.visible = op > 0.001;
        s.el.style.zIndex = i === ci ? '20' : String(10 + Math.round(op * 5));
        if ((!s.video || !s.ready) && s.img) {
          const sc = reduce ? 1 : 1.03 + local * 0.14;
          s.img.style.transform = `scale(${sc.toFixed(3)})`;
        }
      });

      for (let i = 0; i < N; i += 1) {
        const seg = sectionSeg[i];
        const c = copyRefs.current[i];
        if (!seg || !c) continue;
        const pr = clamp((y - seg.start) / (seg.end - seg.start));
        const before = y < seg.start;
        const after = y > seg.end;
        let cop;
        if (i === 0) cop = after ? 0 : smooth(1 - pr / 0.62);
        else if (i === N - 1) cop = before ? 0 : smooth(pr / 0.4);
        else cop = before || after ? 0 : smooth(1 - Math.abs(pr - 0.5) / 0.5);
        c.style.opacity = cop;
        c.style.transform = reduce ? 'none' : `translateY(${(0.5 - pr) * 4}vh)`;
        c.style.pointerEvents = cop > 0.5 ? 'auto' : 'none';
        c.style.visibility = cop > 0.001 ? 'visible' : 'hidden';
      }

      const cur = segs[ci];
      const near = clamp(
        cur.kind === 'dive' ? cur.si
          : ((y - cur.start) / (cur.end - cur.start) > 0.5 ? cur.si + 1 : cur.si),
        0, N - 1,
      );
      if (near !== activeIndex) {
        activeIndex = near;
        dotRefs.current.forEach((d, k) => d && d.classList.toggle('is-active', k === near));
        root.style.setProperty('--swh-accent', sections[near].accent || '');
      }
      if (barRef.current) barRef.current.style.transform = `scaleX(${clamp(y / (totalW * vh))})`;
      if (hintRef.current) hintRef.current.style.opacity = clamp(1 - y / (0.5 * vh));
    }

    function raf() {
      if (stopped) return;
      const eps = isMobile() ? 0.02 : 0.008;
      segs.forEach((s) => {
        const v = s.video;
        if (!v || !s.ready || v.seeking) return;
        if (!s.visible && Math.abs(s.cur - s.target) < 0.002) return;
        s.cur += (s.target - s.cur) * (reduce ? 1 : 0.18);
        const t = clamp(s.cur, 0, 0.999) * (v.duration || 1);
        if (Math.abs(v.currentTime - t) > eps) {
          try { v.currentTime = t; } catch (e) { /* not seekable yet */ }
        }
      });
      rafId = requestAnimationFrame(raf);
    }

    jumpRef.current = (i) => {
      const seg = sectionSeg[i];
      if (!seg) return;
      const top = window.scrollY + root.getBoundingClientRect().top + seg.start + (seg.end - seg.start) * 0.5;
      window.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
    };

    const onScroll = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(read);
      }
    };
    const onResize = () => {
      if (coarse && window.innerWidth === laidOutW) return;
      layout();
    };
    const onFirstGesture = () => {
      if (userReady) return;
      userReady = true;
      segs.forEach((s) => primeVideo(s.video));
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', layout);
    window.addEventListener('load', layout);
    window.addEventListener('pointerdown', onFirstGesture, { once: true, passive: true });
    window.addEventListener('touchstart', onFirstGesture, { once: true, passive: true });
    layout();
    rafId = requestAnimationFrame(raf);

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      controller.abort();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', layout);
      window.removeEventListener('load', layout);
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('touchstart', onFirstGesture);
      segs.forEach((s) => {
        if (!s.video) return;
        s.video.pause();
        s.video.removeAttribute('src');
        s.video.load();
        s.video.remove();
        if (s.el) s.el.classList.remove('has-clip');
      });
      objectUrls.forEach((u) => URL.revokeObjectURL(u));
      jumpRef.current = () => {};
      root.style.height = '';
    };
  }, [enabled, config, sections, segments]);

  if (!enabled) return fallback;

  const N = sections.length;

  return (
    <section ref={rootRef} className="swh" aria-label="Akiyom dünyası">
      <div className="swh-sticky">
        <div className="swh-sky" aria-hidden="true" />
        <div className="swh-stage" aria-hidden="true">
          {segments.map((s, i) => (
            <div
              key={`${s.kind}-${s.si}`}
              ref={(node) => { sceneRefs.current[i] = node; }}
              className="swh-scene"
              style={{ opacity: i === 0 ? 1 : 0 }}
            >
              {s.still && (
                <img
                  className="swh-scene__still"
                  src={s.still}
                  alt=""
                  decoding="async"
                  loading={i === 0 ? 'eager' : 'lazy'}
                  fetchpriority={i === 0 ? 'high' : undefined}
                />
              )}
            </div>
          ))}
        </div>

        <div className="swh-copylayer">
          {sections.map((s, i) => {
            const Title = i === 0 ? 'h1' : 'h2';
            return (
              <article
                key={s.id || i}
                ref={(node) => { copyRefs.current[i] = node; }}
                className={`swh-copy${i === 0 ? ' swh-copy--brand' : ''}`}
                style={{
                  '--swh-accent': s.accent || undefined,
                  opacity: i === 0 ? 1 : 0,
                  visibility: i === 0 ? 'visible' : 'hidden',
                }}
              >
                <span className="swh-copy__num">{pad(i + 1)} / {pad(N)}</span>
                {s.eyebrow && <span className="swh-copy__eyebrow">{s.eyebrow}</span>}
                {s.title && <Title className="swh-copy__title">{s.title}</Title>}
                {s.body && <p className="swh-copy__body">{s.body}</p>}
                {s.tags && s.tags.length > 0 && (
                  <ul className="swh-copy__tags">
                    {s.tags.map((t) => <li key={t}>{t}</li>)}
                  </ul>
                )}
                {s.cta && <CtaButtons cta={s.cta} onPrimaryCta={onPrimaryCta} />}
              </article>
            );
          })}
        </div>

        <nav className="swh-route" aria-label="Bölümler">
          {sections.map((s, i) => (
            <button
              key={s.id || i}
              type="button"
              ref={(node) => { dotRefs.current[i] = node; }}
              className={`swh-route__dot${i === 0 ? ' is-active' : ''}`}
              style={{ '--swh-accent': s.accent || undefined }}
              onClick={() => jumpRef.current(i)}
              aria-label={s.label}
            >
              <span className="swh-route__label">{s.label}</span>
              <i />
            </button>
          ))}
        </nav>

        <div ref={hintRef} className="swh-hint" aria-hidden="true">
          <span>{config.hint || 'Kaydırın'}</span>
          <i />
        </div>
        <div className="swh-progress" aria-hidden="true"><span ref={barRef} /></div>
      </div>
    </section>
  );
};

export default ScrollWorldHero;
