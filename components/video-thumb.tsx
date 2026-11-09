/**
 * A video, always shown as a tall phone-shaped thumbnail (9:16), so videos are recognisable at a glance.
 * With a cover image it shows the image; without one it draws a quiet phone with the creator's initial.
 */
export function VideoThumb({
  cover,
  handle,
  size = "sm",
  href,
  label,
}: {
  cover?: string | null;
  handle?: string | null;
  size?: "xs" | "sm" | "md";
  href?: string | null;
  /** Accessible name when the thumbnail is a link. */
  label?: string;
}) {
  const initial = (handle ?? "").replace(/^@/, "").slice(0, 1).toUpperCase() || "▶";
  const body = (
    <>
      {cover ? (
        // Covers come from TikTok's CDN or signed Storage links; next/image would need every host listed.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span className="video-thumb-initial" aria-hidden="true">{initial}</span>
      )}
      <span className="video-thumb-play" aria-hidden="true" />
    </>
  );
  return href ? (
    <a className={`video-thumb video-thumb-${size}`} href={href} target="_blank" rel="noreferrer" aria-label={label ?? "Open the video"}>
      {body}
    </a>
  ) : (
    <span className={`video-thumb video-thumb-${size}`} aria-hidden="true">
      {body}
    </span>
  );
}
