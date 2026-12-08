import assert from "node:assert/strict";
import test from "node:test";
import {
  isNonAiSafebooruPost,
  pickBestOfficialArt,
  toCorsSafeImageUrl,
  toDanbooruCharacterTag,
} from "./animeArtFinder";

test("toDanbooruCharacterTag converts character names cleanly to underscore tags", () => {
  assert.equal(toDanbooruCharacterTag("Toji Fushiguro"), "toji_fushiguro");
  assert.equal(toDanbooruCharacterTag("  Killua   Zoldyck  "), "killua_zoldyck");
  assert.equal(toDanbooruCharacterTag("Guts (Berserk)"), "guts_(berserk)");
});

test("isNonAiSafebooruPost strictly rejects AI-generated tags, non-general ratings, and videos", () => {
  assert.equal(
    isNonAiSafebooruPost({
      id: 1,
      rating: "g",
      tag_string: "toji_fushiguro 1boy solo highres",
      large_file_url: "https://cdn.donmai.us/sample/toji.jpg",
    }),
    true
  );

  assert.equal(
    isNonAiSafebooruPost({
      id: 2,
      rating: "g",
      tag_string: "toji_fushiguro ai-generated 1boy",
      large_file_url: "https://cdn.donmai.us/sample/ai.jpg",
    }),
    false
  );

  assert.equal(
    isNonAiSafebooruPost({
      id: 3,
      rating: "g",
      tag_string: "frieren stable_diffusion solo",
      large_file_url: "https://cdn.donmai.us/sample/sd.png",
    }),
    false
  );

  assert.equal(
    isNonAiSafebooruPost({
      id: 4,
      rating: "s",
      tag_string: "frieren 1girl",
      large_file_url: "https://cdn.donmai.us/sample/sensitive.jpg",
    }),
    false
  );

  assert.equal(
    isNonAiSafebooruPost({
      id: 5,
      rating: "g",
      tag_string: "gojo_satoru animated",
      large_file_url: "https://cdn.donmai.us/original/clip.mp4",
    }),
    false
  );
});

test("toCorsSafeImageUrl routes anime CDNs through same-origin proxy and preserves local/data URLs", () => {
  assert.equal(toCorsSafeImageUrl("/portraits/gojo.jpg"), "/portraits/gojo.jpg");
  assert.equal(toCorsSafeImageUrl("data:image/png;base64,abc"), "data:image/png;base64,abc");
  assert.equal(
    toCorsSafeImageUrl("https://s4.anilist.co/file/anilistcdn/character/large/b422.png"),
    "/api/image-proxy?url=https%3A%2F%2Fs4.anilist.co%2Ffile%2Fanilistcdn%2Fcharacter%2Flarge%2Fb422.png"
  );
  assert.equal(
    toCorsSafeImageUrl("https://cdn.myanimelist.net/images/characters/14/443699.jpg"),
    "/api/image-proxy?url=https%3A%2F%2Fcdn.myanimelist.net%2Fimages%2Fcharacters%2F14%2F443699.jpg"
  );
});

test("pickBestOfficialArt skips placeholder silhouettes and prefers official artwork", () => {
  const best = pickBestOfficialArt({
    query: "Guts",
    anilist: [
      {
        id: "anilist-placeholder",
        url: "https://s4.anilist.co/file/anilistcdn/character/large/default.jpg",
        thumbnailUrl: "",
        source: "anilist",
        sourceLabel: "AniList",
        title: "Guts",
      },
    ],
    jikan: [
      {
        id: "jikan-422",
        url: "https://cdn.myanimelist.net/images/characters/14/443699.jpg",
        thumbnailUrl: "",
        source: "jikan",
        sourceLabel: "MyAnimeList Official",
        title: "Guts",
      },
    ],
    safebooru: [],
    errors: {},
  });

  assert.ok(best);
  assert.equal(best.id, "jikan-422");
});
