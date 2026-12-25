import { TRACKS, type TrackDef } from "../game/data/tracks";

const posters = import.meta.glob<string>("../assets/gp*.webp", { eager: true, import: "default" });

export function trackArt(track: TrackDef) {
  return posters[`../assets/gp${TRACKS.indexOf(track) + 1}.webp`];
}