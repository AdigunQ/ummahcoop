import { memo } from 'react'
import { UmmahWordmark } from '@/components/brand/ummah-logo'

// All the printed details share the aspect ratio of the pass.
function Airfield() {
  return (
    <svg className="pass-print" viewBox="0 0 420 264" fill="none">
      <g stroke="#a5edd3" strokeWidth=".55" opacity=".24">
        {Array.from({ length: 22 }, (_, i) => (
          <circle key={i} cx="285" cy="144" r={64 + 6 * i} />
        ))}
      </g>
      <circle cx="285" cy="144" r="58" fill="#f9d693" />
      <path fill="#cfedd9" d="M198 119h48c-4-4-7-5-12-5-8-11-20-8-25-1-6 0-10 3-11 6Z" />
      <path fill="#8bd0ad" d="M111 196 212 158l15 4 43-13 12 3 52-21 19 4 45-15 22 4v140H111Z" />
      <path fill="#449d83" d="M0 167c66 7 108 33 162 20l88-22 59 5c37 2 59-30 111-23v117H0Z" />
      <path fill="#147961" d="m0 172 96 13 100 13 73-13 47 6 104-27v100H0Z" />
      <g fill="#103e39">
        <path d="M321 200l5-84h11l5 84zm-2-89h25v6h-25zm-2-2-5-14h39l-5 14zM308 94l12-6h23l12 6z" />
        <path d="M323 87v-4h17v4zM331 83V62m6 21v-9" stroke="#123e39" strokeWidth="1.6" />
        <path d="M314 98h35m-33 4h32" stroke="#97d8b6" strokeWidth="1.6" strokeDasharray="4 2" />
        <path d="m330 119-1 75" stroke="#65b49b" strokeWidth="1.5" />
        <path d="M203 214v-21l46-15 39 9 22-10 29 5 81-9v91H198z" />
        <path d="m185 196 64-21 39 9 22-10 29 5 81-9" stroke="#103e39" strokeWidth="3.5" />
        <path d="M215 195h205" strokeWidth="5" stroke="#9fd4a7" strokeDasharray="5 3" />
      </g>
      <path fill="#053e35" d="M0 169c82 4 137 54 242 39l178-9v65H0Z" />
      <path d="M0 248c134-21 200-46 422-38M95 269c94-39 191-54 323-52" stroke="#acdaba" strokeWidth=".7" opacity=".52" />
      <path d="m423 222-138 6 21 40h-64l27-42 154-9" fill="#85d4a4" opacity=".34" />
      <path d="M110 150c37-2 99-23 150-60" stroke="#defce7" strokeWidth="1.2" strokeDasharray="4 5" strokeLinecap="round" />
      <path fill="#f7fff3" transform="translate(267 83) rotate(-26)"
        d="M0 0l-5-12h5l8 9 20-2-11-23h6L43-6h15c8 0 12 2 14 5-2 3-6 5-14 5H43L22 26h-6L28 3 8 2 0 10h-5z" />
    </svg>
  )
}

function SavingsPass() {
  return (
    <div className="savings-art" aria-hidden="true">
      <div className="savings-card pass-back">
        <svg className="pass-print" viewBox="0 0 420 264" fill="none">
          {Array.from({ length: 34 }, (_, i) => (
            <path key={i} stroke="currentColor" strokeWidth=".9"
              d={`M${24 + i * 9} -10 Q${143 + i * 5} ${230 - i * 6} 430 ${268 - i * 7}`} />
          ))}
        </svg>
      </div>
      <div className="savings-card pass-front">
        <Airfield />
        <div className="v-wordmark"><UmmahWordmark /></div>
        <span className="pass-name">Member savings</span>
      </div>
      <svg className="pass-coin" viewBox="0 0 116 124" fill="none">
        <circle cx="58" cy="64" r="55" fill="#ac6827" />
        <circle cx="58" cy="64" r="52" stroke="#efbc68" strokeWidth="5" strokeDasharray="1 3" />
        <circle cx="58" cy="57" r="55" fill="#fff1b9" />
        <circle cx="58" cy="58" r="53.5" fill="#ffcd74" />
        <circle cx="58" cy="58" r="49.5" stroke="#ac6e26" strokeWidth="2.6" strokeDasharray="1 3" />
        <circle cx="58" cy="59" r="44" stroke="#ffedb4" strokeWidth="2" />
        <circle cx="58" cy="57" r="44" stroke="#c88434" strokeWidth="1.8" />
        <path d="M41 83V33L75 83V33M31 51H85M31 65H85" stroke="#ffe9ae" strokeWidth="6" strokeLinejoin="round" transform="translate(0 2)" />
        <path d="M41 83V33L75 83V33M31 51H85M31 65H85" stroke="#8f581e" strokeWidth="6" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

export const SavingsFeature = memo(function SavingsFeature({ title, description }: { title: string; description: string }) {
  return (
    <div className="public-feature">
      <svg className="public-contours" viewBox="0 0 640 500" aria-hidden="true" fill="none">
        {Array.from({ length: 21 }, (_, i) => (
          <path key={i} d={`M-20 ${195 + i * 13} C200 ${30 + i * 18} 425 ${500 - i * 15} 660 ${152 - i * 8}`}
            stroke="currentColor" />
        ))}
      </svg>
      <SavingsPass />
      <div className="public-caption">
        <p>{title}</p>
        <p>{description}</p>
      </div>
    </div>
  )
})
