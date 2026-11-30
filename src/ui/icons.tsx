// One outline icon set, drawn with currentColor at a 1.5 stroke: state comes from CSS colour, never from separate assets.
import React from "react";
const I = ({ d }: { d: React.ReactNode }) => <svg viewBox="0 0 16 16" aria-hidden="true">{d}</svg>;
export const Chevron = () => <I d={<path d="m6 3.5 4.5 4.5L6 12.5" />} />;
export const ChevronDown = () => <I d={<path d="m3.5 6 4.5 4.5L12.5 6" />} />;
export const Check = () => <I d={<path d="m3.5 8.5 3 3 6-7" />} />;
export const Cross = () => <I d={<path d="m4 4 8 8M12 4l-8 8" />} />;
export const Arrow = () => <I d={<path d="M3 8h10M9 4l4 4-4 4" />} />;
export const Expand = () => <I d={<path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" />} />;
export const Shrink = () => <I d={<path d="M13 6.5H9.5V3M3 9.5h3.5V13M9.5 6.5 13.5 2.5M6.5 9.5l-4 4" />} />;
export const Moon = () => <I d={<path d="M13 9.6A5.5 5.5 0 0 1 6.4 3 5.5 5.5 0 1 0 13 9.6Z" />} />;
export const Play = () => <I d={<path d="M5 3.5v9l7-4.5-7-4.5Z" />} />;
export const Send = () => <I d={<path d="M8 13V3.5M4 7l4-4 4 4" />} />;
export const Stop = () => <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="2" /></svg>;
export const External = () => <I d={<path d="M6 3.5H3.5v9h9V10M9 3.5h3.5V7M12.5 3.5 7.5 8.5" />} />;
