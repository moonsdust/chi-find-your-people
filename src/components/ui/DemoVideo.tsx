import { useState } from "react";

// Short looping screen recordings, as video since the GIFs were several MB.
// With reduced motion they wait on the poster with play controls.
export function DemoVideo({
  src,
  poster,
  width,
  height,
  caption,
  className = "",
}: {
  src: string;
  poster: string;
  width: number;
  height: number;
  caption: string;
  className?: string;
}) {
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  return (
    <figure className={`demo-video ${className}`}>
      <video
        src={src}
        poster={poster}
        width={width}
        height={height}
        autoPlay={!still}
        controls={still}
        loop
        muted
        playsInline
        preload="metadata"
        aria-hidden={!still}
      />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
