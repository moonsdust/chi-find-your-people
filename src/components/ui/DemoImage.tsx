// Screenshot with a caption, for showing features on the welcome card and About page.
export function DemoImage({
  src,
  width,
  height,
  alt,
  caption,
  className = "",
}: {
  src: string;
  width: number;
  height: number;
  alt: string;
  caption: string;
  className?: string;
}) {
  return (
    <figure className={`demo-image ${className}`}>
      <img src={src} width={width} height={height} alt={alt} loading="lazy" />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
