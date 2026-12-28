import type { CollectionEntry } from "astro:content";
type Post = CollectionEntry<"articles">;
const topics = {
  moveout: ["01", "04", "07", "11", "15", "18", "22", "24"],
  reuse: ["02", "12", "13", "14", "23"],
};
/** Posts without a listed topic count as pickup, so a new post is never left out. */
export function topicOf(post: Post): "moveout" | "pickup" | "reuse" {
  const id = post.data.translationKey.replace("guide-", "");
  if (topics.moveout.includes(id)) return "moveout";
  return topics.reuse.includes(id) ? "reuse" : "pickup";
}
export const postDate = (post: Post) =>
  post.data.updatedAt || post.data.publishedAt || post.data.preparedAt;
export const newestFirst = (a: Post, b: Post) =>
  (b.data.publishedAt || b.data.preparedAt).localeCompare(
    a.data.publishedAt || a.data.preparedAt,
  ) || a.data.translationKey.localeCompare(b.data.translationKey);
