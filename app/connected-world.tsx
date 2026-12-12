"use client";

import { useEffect, useRef, useState } from "react";

const base = "https://svs.gsfc.nasa.gov/vis/a030000/a030800/a030878";
const poster = `${base}/BlackMarble_2016_rotate_print.jpg`;
const animation = `${base}/BlackMarble_2016_rotate_720p.mp4`;
const greetings = [["Hola", "es"], ["Hello", "en"], ["Bonjour", "fr"], ["Ciao", "it"], ["Olá", "pt"], ["Hallo", "de"], ["你好", "zh"], ["こんにちは", "ja"]];

export default function ConnectedWorld({ reducedMotion = false }: { reducedMotion?: boolean }) {
  const [moving, setMoving] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [posterReady, setPosterReady] = useState(false);
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (reducedMotion || !stage.current || !window.IntersectionObserver) { setMoving(false); return; }
    const media = matchMedia("(min-width: 840px) and (prefers-reduced-motion: no-preference)");
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    let visible = false;
    const update = () => setMoving(visible && !document.hidden && media.matches &&
      !connection?.saveData && !["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? ""));
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); });
    observer.observe(stage.current);
    media.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [reducedMotion]);

  return <figure className="orbital-figure">
    <div className="orbital-stage" ref={stage} aria-hidden="true">
      <div className="orbital-fallback" />
      {/* NASA supplies an already rendered globe. The still also works without WebGL or video. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="earth-media" data-ready={posterReady} src={poster} alt="" width={1024} height={576}
        referrerPolicy="no-referrer" onLoad={() => setPosterReady(true)} onError={() => setPosterReady(false)} />
      {moving && <video className="earth-media earth-video" data-ready={playing} autoPlay muted playsInline loop
        preload="none" src={animation} onPlaying={(event) => {
          event.currentTarget.playbackRate = 0.65;
          setPlaying(true);
        }} onError={() => { setPlaying(false); setMoving(false); }} />}
      <svg className="orbit-lines" viewBox="0 0 840 440" fill="none">
        <path d="M75 259C182 132 563 75 753 197M119 302C263 404 586 365 723 246M170 166C353 76 592 119 689 314" />
        <circle cx="75" cy="259" r="3"/><circle cx="753" cy="197" r="3"/><circle cx="119" cy="302" r="2"/><circle cx="689" cy="314" r="2"/>
      </svg>
      {greetings.map(([label, language]) => <span className="orbital-greeting notranslate" lang={language} translate="no" key={language}>{label}</span>)}
    </div>

  </figure>;
}
