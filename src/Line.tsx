import { STAGES } from '../lib/lab'

/** Public product illustration and the working report scanner share the same optics. */
function Objects() {
  return (
    <defs>
      <linearGradient id="metal" x2="0" y2="1">
        <stop stopColor="#fff" />
        <stop offset=".45" stopColor="#b0cde0" />
        <stop offset="1" stopColor="#6292ba" />
      </linearGradient>
      <linearGradient id="tin" x2="0" y2="1">
        <stop stopColor="#ffb470" />
        <stop offset=".25" stopColor="#ff7947" />
        <stop offset=".7" stopColor="#f54b30" />
        <stop offset="1" stopColor="#bb3834" />
      </linearGradient>
      <linearGradient id="glass" x2="0" y2="1">
        <stop stopColor="#bafdf4" />
        <stop offset=".6" stopColor="#63dfcc" />
        <stop offset="1" stopColor="#13a9ad" />
      </linearGradient>
      <linearGradient id="beam" x2="0" y2="1">
        <stop stopColor="#06ffbf" stopOpacity=".7" />
        <stop offset="1" stopColor="#22ffc8" stopOpacity=".13" />
      </linearGradient>
      <g id="can">
        <path fill="url(#tin)" d="m5 4 11-4h51l8 5v31l-8 5H16L5 37Z" />
        <path stroke="#ffb18a" strokeWidth="3" d="M18 6h46" />
        <path fill="white" stroke="none" d="M31 0q-4 18 15 22t3 19h-8Q51 32 36 27T23 0Z" />
        <path fill="url(#metal)" d="M75 4c6 0 6 34 0 34h-4V4Z" />
        <ellipse cx="6" cy="20" rx="6" ry="18" fill="url(#metal)" />
        <ellipse cx="6" cy="20" rx="3" ry="14" fill="#819cb1" stroke="#446989" />
        <path d="M6 11v8" stroke="#132e4f" strokeWidth="3" />
      </g>
      <g id="bottle">
        <path
          fill="url(#glass)"
          d="M4 6Q5 0 12 2h6q4 3 7 0h13q4 3 6-1h29q13 0 21 10l13 5v17l-13 4Q87 47 74 47H42q-3-4-7 0H23q-3-4-6 0h-6q-5 0-7-5Z"
        />
        <path d="M20 8h50q12 0 19 8" stroke="#e7fffc" strokeWidth="4" fill="none" />
        <path d="M24 16v22m7-22v22m49-17v15m6-14v10" stroke="#139fa7" fill="none" />
        <rect x="40" y="1" width="32" height="46" rx="2" fill="#fff" />
        <path d="M41 26q9-13 16 0t14-2v21H41Z" stroke="none" fill="#1471d9" />
        <path d="M48 13h16m-16 4h12" strokeWidth="2.5" stroke="#19ac9e" />
        <rect x="104" y="12" width="15" height="24" rx="3" fill="#255add" />
        <path stroke="#a4e7ff" d="M108 16v10m5-10v10" />
        <ellipse cx="6" cy="24" rx="5" ry="20" fill="#48bbbd" />
      </g>
      <g id="paper">
        <path d="m0 25 12-19 21 6L42 0l23 12 10-3 15 16-10 7H10Z" fill="#fffdf4" />
        <path d="m12 6 13 20 8-14 17 15L42 0m8 27 15-15 15 20" fill="#d2dced" stroke="#859eb6" />
      </g>
    </defs>
  )
}

function Factory({ id = 'plant' }: { id?: string }) {
  return (
    <g>
      <defs>
        <pattern id={id + 'panes'} width="116" height="109" patternUnits="userSpaceOnUse">
          <rect width="116" height="109" fill="#c9e4f7" />
          <path d="M4 4h48v96H4zm56 0h48v96H60z" fill="#effdff" />
          <path d="M4 80 52 32v30L14 100H4Zm56-56L80 4h28L60 52Z" fill="white" />
          <path d="M4 50h104" stroke="#c9e4f7" strokeWidth="4" />
        </pattern>
        <pattern id={id + 'guard'} width="96" height="65" patternUnits="userSpaceOnUse" y="158">
          <path d="M0 4H96M2 4v57M0 31H96" stroke="#659acc" fill="none" strokeWidth="5" />
        </pattern>
        <linearGradient id={id + 'wall'} x2="0" y2="1">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="white" />
        </linearGradient>
        <mask id={id + 'fade'}>
          <rect width="1440" height="410" fill={'url(#' + id + 'wall)'} />
        </mask>
      </defs>
      <g mask={'url(#' + id + 'fade)'}>
        <path d="M0 0h345l183 118h502L1286 0h154v410H0Z" fill={'url(#' + id + 'panes)'} />
        <path
          d="M0 0h345l183 118h502L1286 0h154M90 0v350M275 0v350m892-292v280M1362 0v340"
          stroke="#76a4cf"
          strokeWidth="16"
          fill="none"
        />
        <path d="m0 134 90-110 167 197M1194 223 1362 35l78 102" stroke="#76a4cf" strokeWidth="9" fill="none" />
        <path d="M0 190h228v-59h95v59h197v-21h50v21h680v-71h112v66h78v225H0Z" fill="#5897cd" />
        <path d="M240 190v-47h70v47m952-10v-49h86v49" fill="#7db6e2" />
        <rect y="158" width="1440" height="66" fill={'url(#' + id + 'guard)'} />
        <path d="M0 211h1440v16H0Z" fill="#4d82b0" />
        <path d="M0 233h1440" stroke="#a2c5e3" strokeWidth="9" />
      </g>
    </g>
  )
}

function Freight() {
  return (
    <>
      <use href="#bottle" transform="translate(2 193) rotate(-11)" />
      <use href="#can" transform="translate(145 190) rotate(5)" />
      <use href="#paper" x="247" y="204" />
      <use href="#bottle" transform="translate(476 222) rotate(174)" />
      <use href="#paper" transform="translate(488 217) scale(.66)" />
      <use href="#can" transform="translate(567 201) rotate(-7)" />
      <use href="#paper" transform="translate(649 215) scale(.6)" />
    </>
  )
}

function Scanner() {
  return (
    <g transform="translate(720)" stroke="#112e58" strokeWidth="3" strokeLinejoin="round">
      <path d="M-119 228V60h25v168M85 49h24v187H85Z" fill="#52799c" />
      <path d="M-111 220V69m203 0v151" stroke="white" opacity=".6" />
      <path d="M-92 47V22q0-7 8-7h22q8 0 8 7v25" fill="var(--beacon,#0ee39f)" />
      <path stroke="white" d="M-85 23v11" />
      <path d="M-98 42h49v9h-49Z" fill="#254e78" />
      <path d="M-24 51V30h38v17m-24-18Q-15 4 24 6h48q23 0 23 42" fill="none" strokeWidth="6" />
      <path d="M-130 122V65l19-18H99l26 18v57l-20 17h-212Z" fill="#b1712d" />
      <path d="M-130 66h235l20-1-26-18h-210Z" fill="#fff1ae" />
      <rect x="-130" y="64" width="238" height="72" rx="9" fill="#ffbe36" />
      <path d="M-127 74h232" stroke="#ffdf77" strokeWidth="6" />
      <path d="M-111 84v32m8-32v32m8-32v32m8-32v32m149 0V84m8 32V84m8 32V84m8 32V84" strokeWidth="4" />
      <rect x="-68" y="75" width="117" height="61" fill="#274671" rx="10" />
      <rect x="-60" y="83" width="101" height="45" fill="#0d2447" rx="7" />
      <circle cx="-9" cy="105" r="19" fill="#6393ca" />
      <circle cx="-9" cy="105" r="13" fill="#073360" />
      <circle cx="-9" cy="105" r="8" fill="#18e4ce" />
      <circle cx="-13" cy="100" r="4" fill="white" stroke="none" />
      <path d="M-49 103h13m10 0h0m44 0h13" stroke="#48ffd4" strokeWidth="4" />
      <path d="M-48 136h77v10h-77Z" fill="#03ffc0" />
      <g stroke="none" className="light">
        <path d="M-44 146h71l56 96H-100Z" fill="url(#beam)" />
        <path d="M-44 146l-56 96M27 146l56 96" stroke="#12e6b6" strokeWidth="2" />
        <path d="M-10 147h3l4 92h-11Z" fill="#a3fff6" className="scan" />
      </g>
    </g>
  )
}

export function Line() {
  return (
    <svg className="line-art" viewBox="0 0 1440 410" aria-hidden="true">
      <Objects />
      <defs>
        <pattern id="legs" width="320" height="410" patternUnits="userSpaceOnUse">
          <path d="m0 390 128-103h25L0 410Zm189-103h25l106 88v22Z" stroke="#193768" strokeWidth="3" fill="#3667a5" />
          <rect x="136" y="301" width="39" height="120" fill="#164b95" stroke="#142d59" strokeWidth="3" />
          <path d="M145 303V410" stroke="#5198ec" strokeWidth="7" />
          <path d="M187 324q0 99-70 99t-75-99" stroke="#203c6d" strokeWidth="6" fill="none" />
        </pattern>
        <pattern id="roller" width="60" height="52" patternUnits="userSpaceOnUse" y="249">
          <circle cx="30" cy="26" r="23" fill="url(#metal)" stroke="#102d59" strokeWidth="3" />
          <circle cx="30" cy="26" r="13" fill="#577da6" stroke="#244b73" strokeWidth="2" />
          <path stroke="#d6eeff" strokeWidth="4" className="axle" d="M30 15v22" />
        </pattern>
        <pattern id="bolts" width="160" height="410" patternUnits="userSpaceOnUse">
          <path d="M4 306h146" stroke="#5fa5ff" strokeWidth="4" />
          <circle cx="9" cy="318" r="4" fill="#adcee9" stroke="#0c2e62" strokeWidth="2" />
        </pattern>
      </defs>
      <Factory />
      <rect width="1440" height="410" fill="url(#legs)" />
      <path d="M0 219h1440v117H0Z" fill="#172e58" />
      <path d="M0 222h1440v20H0Z" fill="#48628a" />
      <path d="M0 240h1440" stroke="#7490b3" strokeWidth="4" />
      <g className="cargo" stroke="#112e58" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round">
        {[0, 720, 1440].map((x) => (
          <g key={x} transform={`translate(${x})`}>
            <Freight />
          </g>
        ))}
      </g>
      <rect width="1440" y="249" height="52" fill="url(#roller)" />
      <rect width="1440" y="303" height="26" fill="#2061ce" />
      <rect width="1440" height="410" fill="url(#bolts)" />
      <Scanner />
      <path
        className="focus"
        d="M647 183v-17h18m94 0h18v17m0 30v17h-18m-94 0h-18v-17"
        stroke="#fff"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  )
}

// Release page, sales basket, seasonal adjustment, calendar and currency.
const symbols = [
  'M5 2H15L20 7V22H5ZM14 2V8H20M9 12H16M9 16H16',
  'M2 4H5L8 16H19L22 7H6M9 20H10M17 20H18',
  'M12 2V4M12 20V22M2 12H4M20 12H22M5 5L6.5 6.5M17.5 17.5L19 19M5 19L6.5 17.5M17.5 6.5L19 5M17 12A5 5 0 1 1 7 12A5 5 0 1 1 17 12',
  'M3 6H21V21H3ZM3 10H21M8 3V7M16 3V7M8 15H10M14 15H16',
  'M17 7C17 3 7 3 7 8S17 10 17 16S7 20 7 17M12 2V22',
]

export function Rail({
  stop,
  figure,
  replay,
  state,
  onEdit,
  onStage,
}: {
  stop: number
  figure: string
  replay: number
  onEdit: () => void
  onStage: (index: number) => void
  state: 'fault' | 'clear' | 'unknown'
}) {
  return (
    <div className={'rail ' + state} style={{ '--stop': (stop + 0.5) * 20 + '%' } as React.CSSProperties}>
      <svg className="works" aria-hidden="true" viewBox="0 0 1440 228" preserveAspectRatio="none">
        <Factory id="retail" />
      </svg>
      <div className="rail-inner">
        <div className="gantry" />
        <div className="marks">
          {symbols.map((path, i) => (
            <div key={path} className={stop === i ? 'under-scanner' : undefined}>
              <button
                tabIndex={-1}
                aria-label={`Break stage ${i + 1}, ${STAGES[i].name}`}
                onClick={() => onStage(i)}
                type="button"
              >
                <svg viewBox="0 0 24 24">
                  <path
                    d={path}
                    stroke="currentColor"
                    fill="none"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </div>
          ))}
        </div>
        <div className="detector">
          <svg viewBox="585 0 270 236">
            <Scanner />
          </svg>
        </div>
        <button className="shipment" onClick={onEdit} type="button" aria-label="Edit report figure">
          <svg viewBox="0 0 200 116">
            <path d="M3 16 25 3h167l5 9v91l-20 10H7l-4-5Z" stroke="#122f55" strokeWidth="5" fill="#ba7232" />
            <path d="M4 16 25 3h167l-17 13Z" fill="#ffde9b" stroke="#122f55" strokeWidth="4" />
            <rect x="3" y="16" width="174" height="97" rx="4" fill="#ffb955" stroke="#122f55" strokeWidth="5" />
            <path d="M76 18 97 5h32l-19 13v21l-8-4-8 4-8-4-10 4Z" fill="#ffebc0" stroke="#9a5816" strokeWidth="2" />
            <path
              d="M18 92h41m-41 8h23m90 2V86l-6 5m6-5 6 5m12 11V86l-6 5m6-5 6 5m-32 12h37"
              stroke="#563313"
              strokeWidth="3.5"
              fill="none"
            />
            <path d="M8 22h62m45 0h56" stroke="#ffe5a0" strokeWidth="4" />
          </svg>
          <b className={figure.length > 13 ? 'long' : ''}>{figure}</b>
        </button>
        <div key={replay} className="laser" />
      </div>
      <div className="rollers" key={'spin' + replay}>
        <i />
      </div>
    </div>
  )
}
