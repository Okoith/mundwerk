import type { ReactNode } from 'react';

interface IconProps {
  size?: number;
}

// Shapes from design/mockup.dc.html, each with the viewBox it was drawn in.
function lineIcon(viewBox: number, strokeWidth: number, shape: ReactNode) {
  return function Icon({ size = 25 }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${viewBox} ${viewBox}`}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {shape}
      </svg>
    );
  };
}

export const HomeIcon = lineIcon(25, 2.2, <path d="M4 11.5 12.5 4l8.5 7.500V21H4v-9.500ZM10 21v-6h5v6" />);

export const SearchIcon = lineIcon(
  25,
  2.2,
  <>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 5 5" />
  </>,
);

export const PeopleIcon = lineIcon(
  25,
  2.2,
  <>
    <circle cx="9" cy="8.500" r="3.500" />
    <path d="M2.500 20.500c0-4 2.700-6.500 6.500-6.500s6.500 2.500 6.500 6.500M16 5.300a3.500 3.500 0 0 1 0 6.400M18 14.500c2.700.700 4.500 2.900 4.500 6" />
  </>,
);

export const BasketIcon = lineIcon(25, 2.2, <path d="M3.5 10h18l-2 11h-14l-2-11ZM8 10l3-6M17 10l-3-6" />);

export const HeartIcon = lineIcon(
  24,
  2.2,
  <path d="M12 20S3.5 15 3.5 9A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8.5 2C20.5 15 12 20 12 20Z" />,
);

export const MicrophoneIcon = lineIcon(
  38,
  3.4,
  <>
    <rect x="13.5" y="4" width="11" height="19" rx="5.5" fill="currentColor" />
    <path d="M7.5 18.500a11.5 11.5 0 0 0 23 0M19 30v5" />
  </>,
);

export const CameraIcon = lineIcon(
  22,
  2,
  <>
    <path d="M3 7.500h3.500L8.500 5h5l2 2.500H19v10H3Z" />
    <circle cx="11" cy="12" r="3" />
  </>,
);

export const PictureIcon = lineIcon(22, 2, <path d="M3 4.500h16v13H3ZM4 16l4.500-5 3.500 3.500 2.500-2.500 4 4M14 8.500h.01" />);

export const ClockIcon = lineIcon(
  22,
  2.4,
  <>
    <circle cx="11" cy="11" r="8" />
    <path d="M11 6.5V11l3 2" />
  </>,
);

export const BackIcon = lineIcon(22, 2.4, <path d="M13.5 4.5 7 11l6.5 6.5" />);

export const ForwardIcon = lineIcon(22, 2.4, <path d="M8.5 4.5 15 11l-6.5 6.5" />);

export const UpIcon = lineIcon(20, 2.4, <path d="M10 16V4.5M5 9.5l5-5 5 5" />);

export const DownIcon = lineIcon(20, 2.4, <path d="M10 4v11.5M5 10.5l5 5 5-5" />);

export const CrossIcon = lineIcon(16, 2.2, <path d="m3.5 3.5 9 9M12.5 3.5l-9 9" />);

export const CheckIcon = lineIcon(38, 4.5, <path d="m8 20 7.500 7.500L30 11" />);

export const PauseIcon = lineIcon(20, 3, <path d="M7 4.500v11M13 4.500v11" />);

export const PlayIcon = lineIcon(20, 2.4, <path d="M6.500 4v12l9.500-6Z" fill="currentColor" />);

// The three that Apple draws next to the words in its share menu, redrawn in our own line.
export const ShareIcon = lineIcon(24, 2.2, <path d="M8 9.500H5.500V21h13V9.500H16M12 15V3M8 6.500 12 3l4 3.500" />);

export const AddIcon = lineIcon(
  24,
  2.2,
  <>
    <rect x="3.500" y="3.500" width="17" height="17" rx="4.500" />
    <path d="M12 8v8M8 12h8" />
  </>,
);

export const MoreIcon = lineIcon(24, 4, <path d="M5 12h.01M12 12h.01M19 12h.01" />);

export const SwitchIcon = lineIcon(
  24,
  2,
  <>
    <rect x="2" y="6" width="20" height="12" rx="6" />
    <circle cx="16" cy="12" r="3.200" fill="currentColor" />
  </>,
);

export function GripIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      {[4.5, 10, 15.5].flatMap((y) => [7, 13].map((x) => <circle key={`${x} ${y}`} cx={x} cy={y} r="1.8" />))}
    </svg>
  );
}

export function Logo() {
  return (
    <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
      <path
        className="fill-kuerbis"
        d="M3 13C3 6.5 8 2.5 15 2.500S27 6.5 27 13 22 23.5 15 23.500c-1.3 0-2.5-.1-3.7-.4L5 27l1.2-6.200C4.2 19 3 16.3 3 13Z"
      />
      <path className="fill-creme" d="M8.5 12.500h13c0 4-2.7 6.5-6.5 6.500s-6.5-2.5-6.5-6.500Z" />
    </svg>
  );
}
