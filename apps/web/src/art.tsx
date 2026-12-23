export function Genie({ small = false }: { small?: boolean }) {
  return <svg aria-hidden="true" className={small ? 'tiny' : 'mascot'} viewBox="0 0 180 130" fill="none">
    <defs><linearGradient id="violet" x2=".9" y2=".8"><stop stopColor="#af82ff"/><stop offset="1" stopColor="#6031db"/></linearGradient></defs>
    <ellipse cx="90" cy="121" rx="43" ry="4" fill="#7052af" opacity=".12"/>
    <path d="M62 70Q55 50 74 46C103 42 105 70 92 80C77 92 93 96 115 91Q141 84 143 67Q158 115 89 114C63 114 44 95 48 78Z" fill="url(#violet)"/>
    <path fill="url(#violet)" d="M47 70Q39 62 48 48C64 25 103 31 123 45C144 60 137 91 109 99C70 111 38 96 47 70Z"/>
    <path d="M57 57Q70 47 95 50C125 51 129 74 116 85C102 96 68 95 57 84Q46 73 57 57" fill="#301555"/>
    <path d="M70 69v6M104 69v6M81 78q6 8 12 0" stroke="white" strokeWidth="5" strokeLinecap="round"/>
    <path d="M60 79h6m43 0h5" stroke="#f6a7ca" strokeWidth="4" strokeLinecap="round"/>
    <g transform="rotate(-10 90 40)" stroke="#5426b8" strokeWidth="3" strokeLinejoin="round">
      <path fill="#fff" d="M57 45l-1-11C34 22 57 3 72 14C82-4 109 4 109 16C128 10 139 34 115 40L115 48Q85 40 57 45Z"/>
      <path d="M72 40l-3-9M97 40l4-10" stroke="#d6c0ff" strokeLinecap="round"/>
    </g>
    <path d="M52 93Q29 63 28 90Q30 106 52 102M130 89Q140 63 150 77Q156 88 134 98" fill="#9361fb" stroke="#6a3bd5" strokeWidth="2"/>
    {!small && <g><path fill="#ff9e38" d="M23 24q1 14 14 15Q24 40 23 54Q21 40 8 39Q21 37 23 24M152 15q2 10 10 11Q153 27 152 37Q150 27 142 26Q151 24 152 15"/>
    <path fill="#915bf9" d="M164 43q1 11 12 12Q165 56 164 68Q162 56 152 55Q163 54 164 43"/>
    <circle cx="11" cy="74" r="3" fill="#c4a3ff"/></g>}
  </svg>
}

export function Bag() {
  return <svg aria-hidden="true" className="bag" fill="none" viewBox="0 0 180 144">
    <ellipse cx="91" cy="132" rx="58" ry="5" fill="#eee9f7"/>
    <circle cx="91" cy="75" r="60" fill="#f6f1ff"/>
    <g stroke="#7245c6" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
      <path d="M58 52l4-21q12-24 25 0l7 23" stroke="#ad89e8"/>
      <path fill="#dac3ff" d="M38 52l21-9 76 5 10 75-26 7-71-7z"/>
      <path fill="#b897ff" d="M116 57l19-9 10 75-26 7z"/>
      <path fill="#ece0ff" d="M38 52l78 5 3 73-71-7z"/>
      <path d="M60 68q-4-33 14-33t20 35" strokeWidth="4"/>
      <path d="M65 91v4m28-2v4m-19 3q5 7 11 1"/>
    </g>
    <path fill="#ffa842" d="M36 20q1 11 11 12Q37 33 36 45Q34 33 24 32Q35 31 36 20M143 20q2 8 9 9-8 1-9 10-1-8-9-10 8-1 9-9"/>
    <g stroke="#aa85ed" strokeWidth="3" strokeLinecap="round"><path d="M16 70l10 1M16 90l11-5m128-20 9-6m-8 17h10"/></g>
  </svg>
}
