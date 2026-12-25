export function Wordmark() {
  return (
    <h1 className="gp-wordmark" aria-label="Mini GP: Turbo Grand Prix">
      <svg viewBox="0 0 548 124" aria-hidden="true">
        <defs>
          <linearGradient id="ivory" x2="0" y2="1">
            <stop stopColor="#fff" /><stop offset=".52" stopColor="#fff" />
            <stop offset=".54" stopColor="#f2f6ff" /><stop offset="1" stopColor="#c6d1de" />
          </linearGradient>
          <linearGradient id="carmine" x2=".2" y2="1">
            <stop stopColor="#ff5753" /><stop offset=".46" stopColor="#ff2934" />
            <stop offset=".48" stopColor="#ff1527" /><stop offset="1" stopColor="#cf001c" />
          </linearGradient>
          <path id="mini" d="M0 98V7Q0 0 7 0H40L56 44 73 0H112V98H83V42L65 86H46L29 42V98Z M120 0H151V98H120Z M159 98V0H190L224 49V0H253V98H223L188 48V98Z M261 0H292V98H261Z" />
          <path id="gp" fillRule="evenodd" d="M400 30H368V28Q368 23 363 23H342Q336 23 336 29V68Q336 74 342 74H369V60H351V41H400V98H335Q305 98 305 69V30Q305 0 335 0H373Q400 0 400 25Z M408 98V0H477Q505 0 505 28V42Q505 69 477 69H440V98Z M440 24V45H466Q473 45 473 39V30Q473 24 466 24Z" />
        </defs>
        <g transform="translate(35 7) skewX(-15)" strokeLinejoin="round">
          <g fill="#090f21" stroke="#090f21" strokeWidth="12">
            <use href="#mini" y="6" /><use href="#gp" y="6" />
            <use href="#mini" /><use href="#gp" />
          </g>
          <use href="#mini" y="6" fill="#637089" />
          <use href="#gp" y="6" fill="#92001b" />
          <use href="#mini" fill="url(#ivory)" stroke="#fff" strokeWidth="1.2" />
          <use href="#gp" fill="url(#carmine)" stroke="#ff5558" strokeWidth="1.2" />
          <path d="M5 2H37M76 2H109M123 2H148M162 2H188M226 2H250M264 2H289" stroke="#fff" strokeWidth="2" />
          <path d="M320 6Q326 2 337 2H375M411 2H478Q487 2 493 5" fill="none" stroke="#ffaaa6" strokeWidth="1.6" />
        </g>
      </svg>
      <span>Turbo Grand Prix</span>
    </h1>
  );
}