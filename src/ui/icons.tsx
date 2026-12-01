// One outline icon set, drawn with currentColor at a 1.5 stroke: state comes from CSS colour, never from separate assets.
import React from "react";
const I = ({ d }: { d: React.ReactNode }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    {d}
  </svg>
);
export const Chevron = () => <I d={<path d="m6 3.5 4.5 4.5L6 12.5" />} />;
export const ChevronDown = () => <I d={<path d="m3.5 6 4.5 4.5L12.5 6" />} />;
export const Check = () => <I d={<path d="m3.5 8.5 3 3 6-7" />} />;
export const Cross = () => <I d={<path d="m4 4 8 8M12 4l-8 8" />} />;
export const Arrow = () => <I d={<path d="M3 8h10M9 4l4 4-4 4" />} />;
export const Expand = () => (
  <I d={<path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" />} />
);
export const Minus = () => <I d={<path d="M3.5 8h9" />} />;
export const Shrink = () => (
  <I d={<path d="M13 6.5H9.5V3M3 9.5h3.5V13M9.5 6.5 13.5 2.5M6.5 9.5l-4 4" />} />
);
export const Moon = () => <I d={<path d="M13 9.6A5.5 5.5 0 0 1 6.4 3 5.5 5.5 0 1 0 13 9.6Z" />} />;
export const Play = () => <I d={<path d="M5 3.5v9l7-4.5-7-4.5Z" />} />;
export const Send = () => <I d={<path d="M8 13V3.5M4 7l4-4 4 4" />} />;
export const Stop = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    <rect x="3.5" y="3.5" width="9" height="9" rx="2" />
  </svg>
);
export const PopOut = () => (
  <I
    d={
      <>
        <rect x="2.5" y="4.5" width="9" height="9" rx="1.5" />
        <path d="M7.5 2.5h6v6M13.5 2.5 8 8" />
      </>
    }
  />
);
/** The GitHub mark (fill, single colour). */
export const GitHubMark = () => (
  <svg viewBox="0 0 16 16" aria-hidden="true" className="ghmark">
    <path
      fill="currentColor"
      d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8Z"
    />
  </svg>
);
/** The tablins mark: the tab goblin, one colour (currentColor), eyes cut out. */
export const Mark = ({ size = 22 }: { size?: number }) => (
  <svg
    className="brandmark"
    viewBox="-2 2 68 58"
    width={size}
    height={Math.round((size * 58) / 68)}
    fill="currentColor"
    aria-hidden="true"
  >
    <path d="M16 21 L2.06 14.44 Q-1 13 2.06 16.96 Q10 33 16 35 Z M48 21 L61.94 14.44 Q65 13 61.94 16.96 Q54 33 48 35 Z" />
    <path
      d="M9 56 q5 0 5 -5 V25 a11 11 0 0 1 11 -11 h14 a11 11 0 0 1 11 11 V51 q0 5 5 5 Z M29 29 h0 a3 3 0 0 1 3 3 v6 a3 3 0 0 1 -3 3 h-0 a3 3 0 0 1 -3 -3 v-6 a3 3 0 0 1 3 -3 Z M41 29 h0 a3 3 0 0 1 3 3 v6 a3 3 0 0 1 -3 3 h-0 a3 3 0 0 1 -3 -3 v-6 a3 3 0 0 1 3 -3 Z"
      fillRule="evenodd"
    />
  </svg>
);
export const External = () => <I d={<path d="M6 3.5H3.5v9h9V10M9 3.5h3.5V7M12.5 3.5 7.5 8.5" />} />;
export const Back = () => <I d={<path d="M13 8H3M7 4 3 8l4 4" />} />;
export const IcModels = () => (
  <I
    d={
      <>
        <rect x="4" y="4" width="8" height="8" rx="2" />
        <path d="M6.5 2v2M9.5 2v2M6.5 12v2M9.5 12v2M2 6.5h2M2 9.5h2M12 6.5h2M12 9.5h2" />
      </>
    }
  />
);
export const IcEnv = () => (
  <I
    d={
      <>
        <rect x="2" y="3" width="12" height="8" rx="1.5" />
        <path d="M6 14h4M8 11v3" />
      </>
    }
  />
);
export const IcShield = () => (
  <I d={<path d="M8 2 3.5 4v4c0 2.8 1.9 4.6 4.5 6 2.6-1.4 4.5-3.2 4.5-6V4L8 2Z" />} />
);
export const IcSliders = () => (
  <I
    d={
      <>
        <path d="M2.5 5h5M11.5 5h2M2.5 11h2M8.5 11h5" />
        <circle cx="9.5" cy="5" r="1.6" />
        <circle cx="6.5" cy="11" r="1.6" />
      </>
    }
  />
);
export const IcGear = () => (
  <I
    d={
      <>
        <circle cx="8" cy="8" r="2" />
        <path d="M8 2v1.6M8 12.4V14M2 8h1.6M12.4 8H14M3.8 3.8l1.1 1.1M11.1 11.1l1.1 1.1M12.2 3.8l-1.1 1.1M4.9 11.1l-1.1 1.1" />
      </>
    }
  />
);
export const IcList = () => (
  <I d={<path d="M6 4.5h7M6 8h7M6 11.5h7M3 4.5h.01M3 8h.01M3 11.5h.01" />} />
);
export const IcFile = () => <I d={<path d="M4.5 2.5h4.5l2.5 2.5v8h-7v-10.5ZM9 2.5V5h2.5" />} />;
export const IcCode = () => <I d={<path d="m5.5 4.5-3 3.5 3 3.5M10.5 4.5l3 3.5-3 3.5" />} />;
export const IcLink = () => (
  <I
    d={
      <path d="M7 9a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 9 3.5l-.7.7M9 7a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 7 12.5l.7-.7" />
    }
  />
);
export const IcSearch = () => (
  <I
    d={
      <>
        <circle cx="7" cy="7" r="4" />
        <path d="m10 10 3.5 3.5" />
      </>
    }
  />
);
export const IcGlobe = () => (
  <I
    d={
      <>
        <circle cx="8" cy="8" r="5.5" />
        <path d="M2.5 8h11M8 2.5c1.8 1.6 2.6 3.4 2.6 5.5S9.8 11.9 8 13.5C6.2 11.9 5.4 10.1 5.4 8S6.2 4.1 8 2.5Z" />
      </>
    }
  />
);
export const IcTable = () => (
  <I
    d={
      <>
        <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
        <path d="M2.5 6.5h11M6.5 6.5V13" />
      </>
    }
  />
);
export const IcHandoff = () => (
  <I d={<path d="M3 5h8.5M9 2.5 11.5 5 9 7.5M13 11H4.5M7 8.5 4.5 11 7 13.5" />} />
);
export const IcKey = () => (
  <I
    d={
      <>
        <circle cx="5.5" cy="10.5" r="2.5" />
        <path d="M7.4 8.6 13 3M11 5l1.5 1.5" />
      </>
    }
  />
);
export const IcBell = () => (
  <I d={<path d="M4 11V7.5a4 4 0 1 1 8 0V11l1 1.5H3L4 11ZM6.5 14h3" />} />
);
export const IcSparkle = () => (
  <I d={<path d="M8 2.5 9.3 6.7 13.5 8 9.3 9.3 8 13.5 6.7 9.3 2.5 8 6.7 6.7 8 2.5Z" />} />
);
export const IcPlus = () => <I d={<path d="M8 3v10M3 8h10" />} />;
export const IcMemory = () => (
  <I
    d={
      <>
        <path d="M4 2.5h6.5L13 5v8.5H4v-11Z" />
        <path d="M6.5 7h4M6.5 9.5h4M6.5 12h2" />
      </>
    }
  />
);
export const IcSkill = () => (
  <I
    d={<path d="M8 2.5 2.5 5.5 8 8.5l5.5-3L8 2.5ZM2.5 8.5 8 11.5l5.5-3M2.5 11.5 8 14.5l5.5-3" />}
  />
);
