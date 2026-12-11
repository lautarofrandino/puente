export default function ConnectedWorld() {
  return <svg className="connected-world" viewBox="0 0 580 320" aria-hidden="true">
    <defs>
      <radialGradient id="world-glow">
        <stop stopColor="#7395F5" stopOpacity=".18" />
        <stop offset="1" stopColor="#7395F5" stopOpacity="0" />
      </radialGradient>
    </defs>
    <ellipse cx="355" cy="163" rx="219" ry="148" fill="url(#world-glow)" />
    <g fill="none" stroke="#79E5D5" strokeWidth="1.1" opacity=".33">
      <circle cx="355" cy="160" r="115"/>
      <ellipse cx="355" cy="160" rx="55" ry="115"/>
      <ellipse cx="355" cy="160" rx="94" ry="115"/>
      <ellipse cx="355" cy="160" rx="115" ry="50"/>
      <ellipse cx="355" cy="160" rx="115" ry="85"/>
      <path d="M240 160h230M355 45v230"/>
    </g>
    <g className="world-orbits" fill="none" strokeWidth="1.3">
      <path d="M249 128Q353 20 447 177M279 233Q306 108 440 94" stroke="#79E5D5"/>
      <path d="M265 104Q388 105 415 255M317 59Q328 180 454 213" stroke="#7395F5"/>
    </g>
    <g fill="#79E5D5"><circle cx="249" cy="128" r="3"/><circle cx="447" cy="177" r="4"/><circle cx="279" cy="233" r="3"/><circle cx="440" cy="94" r="3"/></g>
    <g fill="#7395F5"><circle cx="265" cy="104" r="3"/><circle cx="415" cy="255" r="3"/><circle cx="317" cy="59" r="3"/><circle cx="454" cy="213" r="3"/></g>
  </svg>;
}
