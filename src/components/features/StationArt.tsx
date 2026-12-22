/** Drawing of a petrol station for the sign-in page. src/motion.css moves the car, screens and fuel as the form is filled in. */
export function StationArt() {
  return (
    <svg className="login-station" viewBox="0 0 640 390" fill="none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="station-ground" x1="85" y1="210" x2="580" y2="370" gradientUnits="userSpaceOnUse">
          <stop stopColor="#426c68" />
          <stop offset="1" stopColor="#1c4246" />
        </linearGradient>
        <linearGradient id="station-roof" x1="130" y1="90" x2="500" y2="160" gradientUnits="userSpaceOnUse">
          <stop stopColor="#c4ffe0" />
          <stop offset="1" stopColor="#70c9ac" />
        </linearGradient>
      </defs>
      <path d="M48 282 293 160 603 291 355 376Z" fill="url(#station-ground)" />
      <path d="m48 282 307 80 248-71-248 85Z" fill="#143b3e" />
      <path d="m75 303 230 59m-132-94 319 76" stroke="#698a82" strokeWidth="2" strokeDasharray="15 12" />
      <path d="m112 267 97-48 79 35-99 49Z" fill="#a6f2cb" opacity=".12" />
      <path d="m360 200 105-48 72 32v100l-105 48-72-32Z" fill="#264c4b" />
      <path d="m432 232 105-48v100l-105 48Z" fill="#315f59" />
      <path d="m360 200 72 32v100l-72-32Z" fill="#1b3e40" />
      <path d="m447 240 68-31v48l-68 31Z" fill="#89c4b6" />
      <path d="m456 243 22-10v39l-22 10Zm30-14 20-9v39l-20 9Z" fill="#193f44" />
      <path d="m371 221 42 19v57l-42-19Z" fill="#72a89a" />
      <path d="m378 231 27 12v44l-27-12Z" fill="#14383c" />
      <path d="m153 118 16 7v151l-16-7Z" fill="#47756a" />
      <path d="m169 125 11-6v150l-11 7Z" fill="#8fc6b0" />
      <path d="m426 153 16 7v148l-16-7Z" fill="#47756a" />
      <path d="m442 160 11-6v148l-11 6Z" fill="#8fc6b0" />
      <g transform="translate(0 26)">
        <path d="m227 180 41 17v83l-41-17Z" fill="#dcf9e7" />
        <path d="m268 197 21-10v84l-21 9Z" fill="#8dc5ae" />
        <path d="m227 180 22-10 40 17-21 10Z" fill="#b3ead1" />
        <path className="station-screen" d="m235 195 25 10v23l-25-10Z" fill="#173d40" />
        <path d="m239 202 17 7m-17-1 12 5" stroke="#a6f2cb" strokeWidth="2" />
        <path d="m236 237 23 10v18l-23-10Z" fill="#59a58b" />
        <path d="M283 203c27 4 24 25 24 45 0 25-19 22-19 7v-16" stroke="#133438" strokeWidth="7" strokeLinecap="round" />
        <path className="station-fuel" d="M283 203c27 4 24 25 24 45 0 25-19 22-19 7v-16" stroke="#a6f2cb" strokeWidth="3" strokeLinecap="round" />
        <path d="m284 230 9 4v15l-9-4Z" fill="#a6f2cb" />
        <path d="m323 220 32 14v66l-32-14Z" fill="#dcf9e7" />
        <path d="m355 234 18-9v66l-18 9Z" fill="#8dc5ae" />
        <path d="m323 220 18-9 32 14-18 9Z" fill="#b3ead1" />
        <path className="station-screen" d="m330 233 19 8v18l-19-8Z" fill="#173d40" />
        <path d="m330 267 19 8v13l-19-8Z" fill="#59a58b" />
        <path d="M368 239c18 1 20 15 20 31 0 18-13 19-13 7v-13" stroke="#133438" strokeWidth="5" strokeLinecap="round" />
      </g>
      <g className="station-car">
        <path d="M-7 0 84 28 121 10 31-18Z" fill="#0d2b2f" opacity=".45" />
        <path d="M0-7 83 19V5L0-23Z" fill="#e9b949" />
        <path d="m83 19 33-16v-14L83 5Z" fill="#c9962f" />
        <path d="M0-23 83 5l33-16-83-28Z" fill="#f6d27a" />
        <path d="m8-20 55 17-13-23-30-9Z" fill="#e9b949" />
        <path d="m63-3 31-15-17-21-27 13Z" fill="#23484c" />
        <path d="m20-35 30 9 27-13-30-9Z" fill="#fbe3a4" />
        <path d="m13-21 20 6 2-12-14-4Zm23 7 22 7-9-16-11-3Z" fill="#23484c" />
        <path d="m87 12 6-3V4l-6 3Zm19-10 6-2v-5l-6 2Z" fill="#fffbe6" />
        <ellipse cx="17" cy="-1" rx="7" ry="8" fill="#0f2a2e" /><ellipse cx="17" cy="-1" rx="3" ry="3.5" fill="#b9cfc7" />
        <ellipse cx="66" cy="14" rx="7" ry="8" fill="#0f2a2e" /><ellipse cx="66" cy="14" rx="3" ry="3.5" fill="#b9cfc7" />
      </g>
      <path d="m115 115 164-77 280 116-164 78Z" fill="url(#station-roof)" />
      <path d="m115 115 280 117v23L115 138Z" fill="#53aa8c" />
      <path d="m395 232 164-78v24l-164 77Z" fill="#b4f8d3" />
      <path d="m147 116 134-62 244 101-133 63Z" stroke="#e3ffee" strokeWidth="2" opacity=".65" />
      <ellipse cx="110" cy="252" rx="24" ry="11" fill="#173b3c" />
      <path d="M108 248v-45" stroke="#7aa48b" strokeWidth="5" />
      <path d="M108 174c-31 20-29 45 0 45 31 0 30-25 0-45Z" fill="#6ca886" />
      <ellipse cx="567" cy="302" rx="17" ry="8" fill="#173b3c" />
      <path d="M567 298v-29" stroke="#7aa48b" strokeWidth="4" />
      <path d="M567 245c-23 16-22 34 0 34 23 0 22-18 0-34Z" fill="#8bc5a0" />
      <circle cx="530" cy="80" r="5" fill="#a6f2cb" opacity=".6" />
      <circle cx="116" cy="177" r="3" fill="#a6f2cb" opacity=".4" />
    </svg>
  );
}
