import { useId } from "react";
import "./buddy-face.css";

export function BuddyFace({ active, low, amount }: { active: boolean; low: boolean; amount?: string }) {
  const id = useId().replace(/:/g, "");
  const paint = (part: string) => `url(#${id}-${part})`;
  const visor = "M8 37C9 18 91 18 92 37Q93 50 92 61C91 80 9 80 8 61Q7 50 8 37Z";
  return <svg aria-hidden="true" viewBox="0 0 100 100" className="buddy-face" data-active={active} data-low={low}>
    <defs>
      <radialGradient id={id+"-pearl"} cx=".4" cy=".21" r=".8">
        <stop stopColor="#fff"/>
        <stop offset=".31" stopColor="#eeedf1"/>
        <stop offset=".69" stopColor="#dfdcdf"/>
        <stop offset=".85" stopColor="#b8b4b4"/>
        <stop offset="1" stopColor="#595453"/>
      </radialGradient>
      <radialGradient id={id+"-rim"}>
        <stop offset=".78" stopColor="#fff" stopOpacity="0"/>
        <stop offset=".95" stopColor="#fff1db" stopOpacity=".25"/>
        <stop offset="1" stopColor="#fff" stopOpacity=".8"/>
      </radialGradient>
      <linearGradient id={id+"-fade"} x2="0" y2="1">
        <stop stopColor="white"/><stop offset=".8" stopColor="white" stopOpacity="0"/>
      </linearGradient>
      <radialGradient id={id+"-shine"}>
        <stop stopColor="white" stopOpacity=".94"/><stop offset="1" stopColor="white" stopOpacity="0"/>
      </radialGradient>
      <mask id={id+"-light"}><circle cx="50" cy="50" r="48" fill={paint("fade")}/></mask>
      <linearGradient id={id+"-glass"} x2=".24" y2=".54">
        <stop stopColor="#98989a"/><stop offset=".35" stopColor="#373638"/>
        <stop offset=".38" stopColor="#101013"/><stop offset="1" stopColor="#070708"/>
      </linearGradient>
      <pattern id={id+"-dots"} width="2.8" height="2.8" patternUnits="userSpaceOnUse">
        <path d="M.7.7h.01M2.1 2.1h.01" stroke="#fff" strokeWidth=".54" strokeLinecap="round" opacity=".09"/>
      </pattern>
    </defs>
    <g className="buddy-shell">
      <circle cx="50" cy="50" r="48" fill={paint("pearl")}/>
      <circle cx="50" cy="50" r="48" fill={paint("rim")} mask={paint("light")}/>
      <ellipse cx="31" cy="14" rx="16" ry="5" transform="rotate(-25 31 14)" fill={paint("shine")}/>
      <path d={visor} fill="none" stroke="white" strokeWidth="1.4" transform="translate(0 .35)"/>
      <path d={visor} fill={paint("glass")} stroke="#333133" strokeWidth=".8"/>
      <path d={visor} fill={paint("dots")}/>
      {amount ? <text x="50" y="49" dominantBaseline="central" textAnchor="middle" fill="#fff"
        fontSize={Math.min(18, 119 / amount.length)} fontWeight="700" style={{fontVariantNumeric:"tabular-nums"}}>{amount}</text> :
        <g className="buddy-eyes" stroke="white" strokeWidth="7.4" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M31.5 42V56M72 42L65 49L72 56"/>
        </g>}
    </g>
  </svg>;
}
