import expandedRosterRaw from "./expandedRosterData.json";
import type { MediaOrigin, PopularityTier } from "../engine/dropRates";

export type BgScene =
  | "void_sky"
  | "moon_shrine"
  | "crimson_domain"
  | "indigo_mist"
  | "starry_meadow"
  | "sunset_city"
  | "blood_moon"
  | "storm_grid"
  | "wall_dusk"
  | "shadow_dungeon"
  | "cherry_dusk"
  | "eclipse_cliff";

export interface LimitedEditionMeta {
  /** Edition label shown on the card in place of stars & print (e.g. "December 2026") */
  editionLabel: string;
  /** Short badge label (e.g. "LIMITED") */
  badge: string;
  /** Inclusive UTC start timestamp of the limited claim window */
  startsAt: number;
  /** Exclusive UTC end timestamp of the limited claim window */
  endsAt: number;
  /** Hide star quality and print number everywhere on the card & embeds */
  hideStarsAndPrint: boolean;
}

export interface CharacterDef {
  id: string;
  name: string;
  shortName: string;
  series: string;
  /** Default real 2D illustration path, or empty string when unassigned (renders minimalist card back) */
  portraitUrl: string;
  bgScene: BgScene;
  bgColors: [string, string, string]; // top, mid, accent
  /** System popularity tier controlling drop-rate weighting (Ultra Popular 5% -> Very Unpopular 36%) */
  popularityTier?: PopularityTier;
  /** Media origin across Anime, Manga, Manhwa, Manhua, Studio Ghibli & Comics */
  mediaOrigin?: MediaOrigin;
  /** Numeric popularity/favourites signal used for sorting & telemetry */
  popularityScore?: number;
  /** Optional limited-time event metadata (no stars, no print number, edition date plaque) */
  limitedEdition?: LimitedEditionMeta;
  /** Optional scheduled UTC release timestamp (ms); unreleased cards stay out of live drops until releaseAt */
  releaseAt?: number;
}

const CORE_CHARACTERS_BASE: CharacterDef[] = [
  {
    id: "gojo",
    name: "Satoru Gojo",
    shortName: "SATORU GOJO",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/gojo.png",
    bgScene: "void_sky",
    bgColors: ["#130A26", "#31145C", "#A855F7"],
  },
  {
    id: "frieren",
    name: "Frieren",
    shortName: "FRIEREN",
    series: "Beyond Journey's End",
    portraitUrl: "/portraits/frieren.png",
    bgScene: "starry_meadow",
    bgColors: ["#14203B", "#263B5E", "#7BE8B4"],
  },
  {
    id: "levi",
    name: "Levi Ackerman",
    shortName: "LEVI ACKERMAN",
    series: "Attack on Titan",
    portraitUrl: "/portraits/levi.webp",
    bgScene: "wall_dusk",
    bgColors: ["#232230", "#473D4A", "#D99268"],
  },
  {
    id: "makima",
    name: "Makima",
    shortName: "MAKIMA",
    series: "Chainsaw Man",
    portraitUrl: "/portraits/makima.png",
    bgScene: "blood_moon",
    bgColors: ["#240E18", "#4A1826", "#E0505A"],
  },
  {
    id: "toji",
    name: "Toji Fushiguro",
    shortName: "TOJI FUSHIGURO",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/toji.jpg",
    bgScene: "moon_shrine",
    bgColors: ["#141A29", "#26334A", "#93B0D4"],
  },
  {
    id: "killua",
    name: "Killua Zoldyck",
    shortName: "KILLUA ZOLDYCK",
    series: "Hunter x Hunter",
    portraitUrl: "/portraits/killua.png",
    bgScene: "storm_grid",
    bgColors: ["#0D1833", "#1A3263", "#59E3FF"],
  },
  {
    id: "sukuna",
    name: "Ryomen Sukuna",
    shortName: "RYOMEN SUKUNA",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/sukuna.png",
    bgScene: "crimson_domain",
    bgColors: ["#21080E", "#4D111C", "#FF4A4A"],
  },
  {
    id: "jinwoo",
    name: "Sung Jinwoo",
    shortName: "SUNG JINWOO",
    series: "Solo Leveling",
    portraitUrl: "/portraits/jinwoo.webp",
    bgScene: "shadow_dungeon",
    bgColors: ["#110E24", "#251E4A", "#8C5EFF"],
  },
  {
    id: "yuta",
    name: "Yuta Okkotsu",
    shortName: "YUTA OKKOTSU",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/yuta.jpg",
    bgScene: "indigo_mist",
    bgColors: ["#13162B", "#262D54", "#6CE0E8"],
  },
  {
    id: "zerotwo",
    name: "Zero Two",
    shortName: "ZERO TWO",
    series: "Darling in the Franxx",
    portraitUrl: "/portraits/zerotwo.png",
    bgScene: "cherry_dusk",
    bgColors: ["#2E1529", "#5C2847", "#FFA3C2"],
  },
  {
    id: "denji",
    name: "Denji",
    shortName: "DENJI",
    series: "Chainsaw Man",
    portraitUrl: "/portraits/denji.png",
    bgScene: "sunset_city",
    bgColors: ["#2E1918", "#6B3026", "#FF933B"],
  },
  {
    id: "guts",
    name: "Guts",
    shortName: "GUTS",
    series: "Berserk",
    portraitUrl: "/portraits/guts.png",
    bgScene: "eclipse_cliff",
    bgColors: ["#1C0A0E", "#421418", "#E0513A"],
  },
  // --- Expanded Archive Roster (60 Iconic Anime Characters, Auto-Fetched Official Non-AI Portraits) ---
  // Jujutsu Kaisen
  { id: "megumi", name: "Megumi Fushiguro", shortName: "MEGUMI", series: "Jujutsu Kaisen", portraitUrl: "", bgScene: "shadow_dungeon", bgColors: ["#0D1321", "#1B2845", "#5EA8FF"] },
  { id: "yuji", name: "Yuji Itadori", shortName: "YUJI ITADORI", series: "Jujutsu Kaisen", portraitUrl: "/portraits/yuji.png", bgScene: "crimson_domain", bgColors: ["#240E14", "#541A24", "#FF6B7A"] },
  { id: "dabura_karaba", name: "Dabura Karaba", shortName: "DABURA KARABA", series: "Jujutsu Kaisen Modulo", portraitUrl: "/portraits/dabura_karaba.png", bgScene: "crimson_domain", bgColors: ["#2A0A1A", "#68182C", "#FFAE34"] },
  { id: "nobara", name: "Nobara Kugisaki", shortName: "NOBARA", series: "Jujutsu Kaisen", portraitUrl: "", bgScene: "sunset_city", bgColors: ["#291518", "#5E2A2E", "#F59E6C"] },
  { id: "nanami", name: "Kento Nanami", shortName: "KENTO NANAMI", series: "Jujutsu Kaisen", portraitUrl: "", bgScene: "wall_dusk", bgColors: ["#1D1B18", "#3D382E", "#E5C16C"] },
  { id: "geto", name: "Suguru Geto", shortName: "SUGURU GETO", series: "Jujutsu Kaisen", portraitUrl: "", bgScene: "moon_shrine", bgColors: ["#12101F", "#282247", "#B794F6"] },
  { id: "choso", name: "Choso", shortName: "CHOSO", series: "Jujutsu Kaisen", portraitUrl: "", bgScene: "blood_moon", bgColors: ["#21090E", "#4D121D", "#E63946"] },
  { id: "mahoraga", name: "Mahoraga", shortName: "MAHORAGA", series: "Jujutsu Kaisen", portraitUrl: "/portraits/mahoraga.png", bgScene: "eclipse_cliff", bgColors: ["#291A06", "#5E3C0A", "#FFD23F"] },
  { id: "hajime_kashimo", name: "Hajime Kashimo", shortName: "HAJIME KASHIMO", series: "Jujutsu Kaisen", portraitUrl: "/portraits/hajime_kashimo.png", bgScene: "storm_grid", bgColors: ["#0E0A1F", "#2D1247", "#00E5FF"] },
  // Tokyo Revengers (Scheduled Upcoming Release)
  {
    id: "senju_kawarasagi",
    name: "Senju Kawarasagi",
    shortName: "SENJU KAWARASAGI",
    series: "Tokyo Revengers",
    portraitUrl: "/portraits/senju_kawarasagi.png",
    bgScene: "indigo_mist",
    bgColors: ["#0F1220", "#222A45", "#F0F4FF"],
    releaseAt: Date.UTC(2027, 0, 22, 7, 15, 0), // Releases in 30 days (Jan 22, 2027 15:15 +08:00)
  },
  // Upcoming 40-Day Scheduled Popular Releases (Feb 3, 2027 18:15 +08:00)
  {
    id: "kinji_hakari",
    name: "Kinji Hakari",
    shortName: "KINJI HAKARI",
    series: "Jujutsu Kaisen",
    portraitUrl: "/portraits/kinji_hakari.jpg",
    bgScene: "crimson_domain",
    bgColors: ["#0B241A", "#1C4F38", "#F43F5E"],
    releaseAt: Date.UTC(2027, 1, 3, 10, 15, 0),
  },
  {
    id: "yoruichi_shihouin",
    name: "Yoruichi Shihouin",
    shortName: "YORUICHI SHIHOUIN",
    series: "Bleach",
    portraitUrl: "/portraits/yoruichi_shihouin.jpg",
    bgScene: "cherry_dusk",
    bgColors: ["#1D111C", "#422138", "#F9A8D4"],
    releaseAt: Date.UTC(2027, 1, 3, 10, 15, 0),
  },
  {
    id: "michael_kaiser",
    name: "Michael Kaiser",
    shortName: "MICHAEL KAISER",
    series: "Blue Lock",
    portraitUrl: "/portraits/michael_kaiser.jpg",
    bgScene: "storm_grid",
    bgColors: ["#0C1830", "#1A3766", "#38BDF8"],
    releaseAt: Date.UTC(2027, 1, 3, 10, 15, 0),
  },
  {
    id: "esdeath",
    name: "Esdeath",
    shortName: "ESDEATH",
    series: "Akame ga Kill!",
    portraitUrl: "/portraits/esdeath.jpg",
    bgScene: "indigo_mist",
    bgColors: ["#0B1629", "#1B3359", "#7DD3FC"],
    releaseAt: Date.UTC(2027, 1, 3, 10, 15, 0),
  },
  {
    id: "pain_nagato",
    name: "Pain (Nagato)",
    shortName: "PAIN (NAGATO)",
    series: "Naruto Shippuden",
    portraitUrl: "/portraits/pain_nagato.jpg",
    bgScene: "eclipse_cliff",
    bgColors: ["#1E0D0D", "#4A1C16", "#F59E0B"],
    releaseAt: Date.UTC(2027, 1, 3, 10, 15, 0),
  },
  // Upcoming 45-Day Scheduled Releases (Feb 12, 2027 16:20 +08:00)
  {
    id: "secre_swallowtail",
    name: "Secre Swallowtail",
    shortName: "SECRE SWALLOWTAIL",
    series: "Black Clover",
    portraitUrl: "/portraits/secre_swallowtail.jpg",
    bgScene: "moon_shrine",
    bgColors: ["#0E1722", "#1F354A", "#E11D48"],
    releaseAt: Date.UTC(2027, 1, 12, 8, 20, 0),
  },
  {
    id: "taro_sakamoto",
    name: "Taro Sakamoto",
    shortName: "TARO SAKAMOTO",
    series: "Sakamoto Days",
    portraitUrl: "/portraits/taro_sakamoto.jpg",
    bgScene: "crimson_domain",
    bgColors: ["#210B1E", "#4A183D", "#F43F5E"],
    releaseAt: Date.UTC(2027, 1, 12, 8, 20, 0),
  },
  {
    id: "yoichi_nagumo",
    name: "Yoichi Nagumo",
    shortName: "YOICHI NAGUMO",
    series: "Sakamoto Days",
    portraitUrl: "/portraits/yoichi_nagumo.jpg",
    bgScene: "sunset_city",
    bgColors: ["#24121C", "#4E2438", "#F59E0B"],
    releaseAt: Date.UTC(2027, 1, 12, 8, 20, 0),
  },
  {
    id: "rion_akao",
    name: "Rion Akao",
    shortName: "RION AKAO",
    series: "Sakamoto Days",
    portraitUrl: "/portraits/rion_akao.jpg",
    bgScene: "storm_grid",
    bgColors: ["#081F26", "#114654", "#2DD4BF"],
    releaseAt: Date.UTC(2027, 1, 12, 8, 20, 0),
  },
  {
    id: "osaragi",
    name: "Osaragi",
    shortName: "OSARAGI",
    series: "Sakamoto Days",
    portraitUrl: "/portraits/osaragi.jpg",
    bgScene: "blood_moon",
    bgColors: ["#120B0F", "#2C1620", "#E11D48"],
    releaseAt: Date.UTC(2027, 1, 12, 8, 20, 0),
  },
  // Chainsaw Man
  { id: "power", name: "Power", shortName: "POWER", series: "Chainsaw Man", portraitUrl: "/portraits/power.png", bgScene: "blood_moon", bgColors: ["#290E16", "#5E1C2D", "#FF5C77"] },
  { id: "aki", name: "Aki Hayakawa", shortName: "AKI HAYAKAWA", series: "Chainsaw Man", portraitUrl: "", bgScene: "indigo_mist", bgColors: ["#111726", "#23304F", "#7FB2F0"] },
  { id: "reze", name: "Reze", shortName: "REZE", series: "Chainsaw Man", portraitUrl: "/portraits/reze.png", bgScene: "cherry_dusk", bgColors: ["#1B1026", "#3E2052", "#E879F9"] },
  { id: "kishibe", name: "Kishibe", shortName: "KISHIBE", series: "Chainsaw Man", portraitUrl: "", bgScene: "wall_dusk", bgColors: ["#18181B", "#323338", "#A1A1AA"] },
  // Solo Leveling
  { id: "chahaein", name: "Cha Hae-In", shortName: "CHA HAE-IN", series: "Solo Leveling", portraitUrl: "", bgScene: "void_sky", bgColors: ["#261C0E", "#523B19", "#FACC15"] },
  { id: "igris", name: "Igris", shortName: "IGRIS", series: "Solo Leveling", portraitUrl: "/portraits/igris.jpg", bgScene: "crimson_domain", bgColors: ["#1A0B18", "#3D1230", "#F43F5E"] },
  { id: "beru", name: "Beru", shortName: "BERU", series: "Solo Leveling", portraitUrl: "", bgScene: "shadow_dungeon", bgColors: ["#0E1428", "#1E2D59", "#38BDF8"] },
  // Hunter x Hunter
  { id: "gon", name: "Gon Freecss", shortName: "GON FREECSS", series: "Hunter x Hunter", portraitUrl: "/portraits/gon.png", bgScene: "starry_meadow", bgColors: ["#0E2418", "#1E4D32", "#4ADE80"] },
  { id: "kurapika", name: "Kurapika", shortName: "KURAPIKA", series: "Hunter x Hunter", portraitUrl: "", bgScene: "crimson_domain", bgColors: ["#1B1726", "#3C294A", "#F43F5E"] },
  { id: "hisoka", name: "Hisoka Morow", shortName: "HISOKA", series: "Hunter x Hunter", portraitUrl: "", bgScene: "cherry_dusk", bgColors: ["#260E21", "#521C44", "#F472B6"] },
  { id: "chrollo", name: "Chrollo Lucilfer", shortName: "CHROLLO", series: "Hunter x Hunter", portraitUrl: "", bgScene: "shadow_dungeon", bgColors: ["#12101B", "#26203B", "#C084FC"] },
  // Attack on Titan
  { id: "eren", name: "Eren Yeager", shortName: "EREN YEAGER", series: "Attack on Titan", portraitUrl: "", bgScene: "eclipse_cliff", bgColors: ["#1F1410", "#452A1F", "#EF4444"] },
  { id: "mikasa", name: "Mikasa Ackerman", shortName: "MIKASA", series: "Attack on Titan", portraitUrl: "", bgScene: "wall_dusk", bgColors: ["#1E1216", "#422129", "#E11D48"] },
  { id: "erwin", name: "Erwin Smith", shortName: "ERWIN SMITH", series: "Attack on Titan", portraitUrl: "", bgScene: "sunset_city", bgColors: ["#1B2028", "#364152", "#F5C84C"] },
  { id: "hange", name: "Hange Zoe", shortName: "HANGE ZOE", series: "Attack on Titan", portraitUrl: "", bgScene: "wall_dusk", bgColors: ["#1F1B17", "#42372C", "#D9A05B"] },
  // Berserk
  { id: "griffith", name: "Griffith", shortName: "GRIFFITH", series: "Berserk", portraitUrl: "", bgScene: "void_sky", bgColors: ["#161824", "#2E334D", "#E2E8F0"] },
  { id: "casca", name: "Casca", shortName: "CASCA", series: "Berserk", portraitUrl: "", bgScene: "eclipse_cliff", bgColors: ["#241414", "#4F2929", "#F59E0B"] },
  // Frieren
  { id: "fern", name: "Fern", shortName: "FERN", series: "Beyond Journey's End", portraitUrl: "", bgScene: "indigo_mist", bgColors: ["#171229", "#312554", "#A78BFA"] },
  { id: "stark", name: "Stark", shortName: "STARK", series: "Beyond Journey's End", portraitUrl: "", bgScene: "sunset_city", bgColors: ["#291112", "#592224", "#FB7185"] },
  { id: "himmel", name: "Himmel", shortName: "HIMMEL", series: "Beyond Journey's End", portraitUrl: "", bgScene: "starry_meadow", bgColors: ["#101E33", "#1F3B63", "#7DD3FC"] },
  // One Piece
  { id: "luffy", name: "Monkey D. Luffy", shortName: "LUFFY", series: "One Piece", portraitUrl: "/portraits/luffy.png", bgScene: "sunset_city", bgColors: ["#290F12", "#5C1E24", "#FACC15"] },
  { id: "zoro", name: "Roronoa Zoro", shortName: "RORONOA ZORO", series: "One Piece", portraitUrl: "", bgScene: "moon_shrine", bgColors: ["#0D2118", "#1A4532", "#34D399"] },
  { id: "law", name: "Trafalgar Law", shortName: "TRAFALGAR LAW", series: "One Piece", portraitUrl: "", bgScene: "storm_grid", bgColors: ["#1A1812", "#3B3520", "#FDE047"] },
  { id: "ace", name: "Portgas D. Ace", shortName: "PORTGAS D. ACE", series: "One Piece", portraitUrl: "", bgScene: "eclipse_cliff", bgColors: ["#2B120C", "#612616", "#FB923C"] },
  { id: "robin", name: "Nico Robin", shortName: "NICO ROBIN", series: "One Piece", portraitUrl: "", bgScene: "cherry_dusk", bgColors: ["#1D1229", "#3D2457", "#D8B4FE"] },
  { id: "shanks", name: "Shanks", shortName: "SHANKS", series: "One Piece", portraitUrl: "", bgScene: "blood_moon", bgColors: ["#240B0E", "#54161D", "#EF4444"] },
  // Bleach
  { id: "ichigo", name: "Ichigo Kurosaki", shortName: "ICHIGO", series: "Bleach", portraitUrl: "", bgScene: "eclipse_cliff", bgColors: ["#1C1110", "#42211C", "#FB923C"] },
  { id: "aizen", name: "Sosuke Aizen", shortName: "SOSUKE AIZEN", series: "Bleach", portraitUrl: "", bgScene: "indigo_mist", bgColors: ["#161224", "#2E244D", "#C4B5FD"] },
  { id: "ulquiorra", name: "Ulquiorra Cifer", shortName: "ULQUIORRA", series: "Bleach", portraitUrl: "", bgScene: "moon_shrine", bgColors: ["#0D1A18", "#1B3833", "#34D399"] },
  { id: "urahara", name: "Kisuke Urahara", shortName: "URAHARA", series: "Bleach", portraitUrl: "", bgScene: "starry_meadow", bgColors: ["#121F1A", "#244236", "#6EE7B7"] },
  { id: "rukia", name: "Rukia Kuchiki", shortName: "RUKIA", series: "Bleach", portraitUrl: "", bgScene: "void_sky", bgColors: ["#0E1B2B", "#1E3A5C", "#BAE6FD"] },
  // Demon Slayer
  { id: "tanjiro", name: "Tanjiro Kamado", shortName: "TANJIRO", series: "Demon Slayer", portraitUrl: "/portraits/tanjiro.png", bgScene: "moon_shrine", bgColors: ["#0F211B", "#24473A", "#F43F5E"] },
  { id: "nezuko", name: "Nezuko Kamado", shortName: "NEZUKO", series: "Demon Slayer", portraitUrl: "/portraits/nezuko.png", bgScene: "cherry_dusk", bgColors: ["#26101B", "#52203A", "#F9A8D4"] },
  { id: "rengoku", name: "Kyojuro Rengoku", shortName: "RENGOKU", series: "Demon Slayer", portraitUrl: "", bgScene: "sunset_city", bgColors: ["#2B130B", "#632914", "#FACC15"] },
  { id: "tengen", name: "Tengen Uzui", shortName: "TENGEN UZUI", series: "Demon Slayer", portraitUrl: "", bgScene: "storm_grid", bgColors: ["#1B1226", "#3C2554", "#F472B6"] },
  { id: "shinobu", name: "Shinobu Kocho", shortName: "SHINOBU", series: "Demon Slayer", portraitUrl: "", bgScene: "starry_meadow", bgColors: ["#18122B", "#36275E", "#C084FC"] },
  // Naruto
  { id: "itachi", name: "Itachi Uchiha", shortName: "ITACHI UCHIHA", series: "Naruto", portraitUrl: "", bgScene: "blood_moon", bgColors: ["#1F090E", "#4A121C", "#EF4444"] },
  { id: "kakashi", name: "Kakashi Hatake", shortName: "KAKASHI", series: "Naruto", portraitUrl: "", bgScene: "storm_grid", bgColors: ["#121B29", "#243752", "#60A5FA"] },
  { id: "madara", name: "Madara Uchiha", shortName: "MADARA", series: "Naruto", portraitUrl: "", bgScene: "eclipse_cliff", bgColors: ["#210B12", "#4D1626", "#F43F5E"] },
  { id: "sasuke", name: "Sasuke Uchiha", shortName: "SASUKE", series: "Naruto", portraitUrl: "/portraits/sasuke.jpg", bgScene: "indigo_mist", bgColors: ["#121029", "#272159", "#818CF8"] },
  { id: "minato", name: "Minato Namikaze", shortName: "MINATO", series: "Naruto", portraitUrl: "", bgScene: "void_sky", bgColors: ["#141D2E", "#283D61", "#FDE047"] },
  // Death Note
  { id: "light", name: "Light Yagami", shortName: "LIGHT YAGAMI", series: "Death Note", portraitUrl: "", bgScene: "crimson_domain", bgColors: ["#1E0D10", "#451B22", "#E04F5F"] },
  { id: "lawliet", name: "L Lawliet", shortName: "L LAWLIET", series: "Death Note", portraitUrl: "", bgScene: "indigo_mist", bgColors: ["#111521", "#232C45", "#94A3B8"] },
  // Cyberpunk: Edgerunners
  { id: "lucy", name: "Lucy Kushinada", shortName: "LUCY", series: "Cyberpunk: Edgerunners", portraitUrl: "", bgScene: "storm_grid", bgColors: ["#141029", "#2E2059", "#38BDF8"] },
  { id: "david", name: "David Martinez", shortName: "DAVID MARTINEZ", series: "Cyberpunk: Edgerunners", portraitUrl: "", bgScene: "sunset_city", bgColors: ["#241D0B", "#524214", "#FACC15"] },
  // Neon Genesis Evangelion
  { id: "rei", name: "Rei Ayanami", shortName: "REI AYANAMI", series: "Neon Genesis Evangelion", portraitUrl: "", bgScene: "void_sky", bgColors: ["#101B2E", "#1F375E", "#93C5FD"] },
  { id: "asuka", name: "Asuka Langley Soryu", shortName: "ASUKA", series: "Neon Genesis Evangelion", portraitUrl: "", bgScene: "crimson_domain", bgColors: ["#290E10", "#5E1D21", "#FB7185"] },
  // Blue Lock
  { id: "isagi", name: "Yoichi Isagi", shortName: "YOICHI ISAGI", series: "Blue Lock", portraitUrl: "", bgScene: "storm_grid", bgColors: ["#0C182E", "#173463", "#38BDF8"] },
  { id: "rin", name: "Rin Itoshi", shortName: "RIN ITOSHI", series: "Blue Lock", portraitUrl: "", bgScene: "moon_shrine", bgColors: ["#0B1F21", "#164247", "#2DD4BF"] },
  // Dandadan
  { id: "momo", name: "Momo Ayase", shortName: "MOMO AYASE", series: "Dandadan", portraitUrl: "", bgScene: "cherry_dusk", bgColors: ["#241024", "#4D1F4D", "#38BDF8"] },
  { id: "okarun", name: "Ken Takakura", shortName: "OKARUN", series: "Dandadan", portraitUrl: "", bgScene: "crimson_domain", bgColors: ["#1A0A12", "#3D1226", "#EF4444"] },
  // Vinland Saga, FMA, Code Geass
  { id: "thorfinn", name: "Thorfinn", shortName: "THORFINN", series: "Vinland Saga", portraitUrl: "", bgScene: "wall_dusk", bgColors: ["#1C1914", "#3D3629", "#E5C16C"] },
  { id: "mustang", name: "Roy Mustang", shortName: "ROY MUSTANG", series: "Fullmetal Alchemist", portraitUrl: "", bgScene: "eclipse_cliff", bgColors: ["#161826", "#2E3252", "#FB923C"] },
  { id: "lelouch", name: "Lelouch Lamperouge", shortName: "LELOUCH", series: "Code Geass", portraitUrl: "", bgScene: "shadow_dungeon", bgColors: ["#1B0E24", "#3B1B4F", "#F43F5E"] },
  // --- Sovereign 1-of-1 Matched Reliquary Roster (18 Bundled Official Portraits: Ghibli · Anime · Manga · Manhwa) ---
  // Matched to 01 · Midnight Clockwork Rose [1/1]
  { id: "ciel", name: "Ciel Phantomhive", shortName: "CIEL PHANTOMHIVE", series: "Black Butler", portraitUrl: "/portraits/ciel.png", bgScene: "indigo_mist", bgColors: ["#0D1224", "#1F2B4D", "#7AA2F7"] },
  { id: "vanitas", name: "Vanitas", shortName: "VANITAS", series: "The Case Study of Vanitas", portraitUrl: "/portraits/vanitas.png", bgScene: "void_sky", bgColors: ["#0B132B", "#1C2E59", "#38BDF8"] },
  { id: "howl", name: "Howl Pendragon", shortName: "HOWL PENDRAGON", series: "Howl's Moving Castle", portraitUrl: "/portraits/howl.png", bgScene: "starry_meadow", bgColors: ["#13182B", "#2A345C", "#93C5FD"] },
  // Matched to 02 · Cathedral Crimson Shatter [1/1]
  { id: "alucard", name: "Alucard", shortName: "ALUCARD", series: "Hellsing Ultimate", portraitUrl: "/portraits/alucard.png", bgScene: "crimson_domain", bgColors: ["#1C060A", "#4A0E17", "#E11D48"] },
  { id: "kaneki", name: "Ken Kaneki", shortName: "KEN KANEKI", series: "Tokyo Ghoul", portraitUrl: "/portraits/kaneki.png", bgScene: "blood_moon", bgColors: ["#16080E", "#3D121F", "#F43F5E"] },
  { id: "raizel", name: "Cadis Etrama Di Raizel", shortName: "RAIZEL", series: "Noblesse", portraitUrl: "/portraits/raizel.png", bgScene: "blood_moon", bgColors: ["#1A0912", "#421121", "#DC2626"] },
  // Matched to 03 · Eclipse Abyss & Seraph [1/1]
  { id: "dokja", name: "Kim Dokja", shortName: "KIM DOKJA", series: "Omniscient Reader's Viewpoint", portraitUrl: "/portraits/dokja.png", bgScene: "shadow_dungeon", bgColors: ["#140D26", "#2E1C54", "#F5C84C"] },
  { id: "violet", name: "Violet Evergarden", shortName: "VIOLET EVERGARDEN", series: "Violet Evergarden", portraitUrl: "/portraits/violet.png", bgScene: "starry_meadow", bgColors: ["#18142B", "#3B2D5E", "#FDE047"] },
  { id: "gilgamesh", name: "Gilgamesh", shortName: "GILGAMESH", series: "Fate/stay night", portraitUrl: "/portraits/gilgamesh.png", bgScene: "eclipse_cliff", bgColors: ["#211408", "#543210", "#FACC15"] },
  // Matched to 04 · Prism Horizon Rift [1/1]
  { id: "haku", name: "Haku", shortName: "HAKU", series: "Spirited Away", portraitUrl: "/portraits/haku.png", bgScene: "void_sky", bgColors: ["#0A1C2B", "#153D59", "#38BDF8"] },
  { id: "baam", name: "Twenty-Fifth Baam", shortName: "TWENTY-FIFTH BAAM", series: "Tower of God", portraitUrl: "/portraits/baam.png", bgScene: "storm_grid", bgColors: ["#0B1530", "#18326B", "#60A5FA"] },
  { id: "mob", name: "Shigeo Kageyama", shortName: "SHIGEO KAGEYAMA", series: "Mob Psycho 100", portraitUrl: "/portraits/mob.png", bgScene: "storm_grid", bgColors: ["#0F122E", "#242A69", "#7DF0FF"] },
  // Matched to 05 · Void Astral Impasto [1/1]
  { id: "musashi", name: "Miyamoto Musashi", shortName: "MIYAMOTO MUSASHI", series: "Vagabond", portraitUrl: "/portraits/musashi.png", bgScene: "wall_dusk", bgColors: ["#10121C", "#24293D", "#CBD5E1"] },
  { id: "joonghyuk", name: "Yoo Joonghyuk", shortName: "YOO JOONGHYUK", series: "Omniscient Reader's Viewpoint", portraitUrl: "/portraits/joonghyuk.png", bgScene: "shadow_dungeon", bgColors: ["#0C0A18", "#1E1838", "#A78BFA"] },
  { id: "kaonashi", name: "No-Face", shortName: "NO-FACE", series: "Spirited Away", portraitUrl: "/portraits/kaonashi.png", bgScene: "indigo_mist", bgColors: ["#090A14", "#1B1E33", "#C4B5FD"] },
  // Matched to 06 · Shrine Nine-Tails Iridescence [1/1]
  { id: "kusuriuri", name: "Medicine Seller", shortName: "MEDICINE SELLER", series: "Mononoke", portraitUrl: "/portraits/kusuriuri.png", bgScene: "moon_shrine", bgColors: ["#0F1A24", "#1E3B4A", "#5EFCE8"] },
  { id: "sesshomaru", name: "Sesshomaru", shortName: "SESSHOMARU", series: "Inuyasha", portraitUrl: "/portraits/sesshomaru.png", bgScene: "moon_shrine", bgColors: ["#121629", "#282E54", "#67E8F9"] },
  { id: "san", name: "San", shortName: "SAN", series: "Princess Mononoke", portraitUrl: "/portraits/san.png", bgScene: "moon_shrine", bgColors: ["#0B1F1D", "#19423D", "#2DD4BF"] },
];

type ExpandedRosterTuple = [
  string, // id
  string, // name
  string, // series
  MediaOrigin, // mediaOrigin
  PopularityTier, // popularityTier
  number, // popularityScore
  string, // portraitUrl
];

interface ExpandedRosterPayload {
  existingPortraitBackfill: Record<string, { img: string; favs: number }>;
  expanded: ExpandedRosterTuple[];
}

const EXPANDED_DATA = expandedRosterRaw as unknown as ExpandedRosterPayload;

const CORE_MEDIA_BY_SERIES: Readonly<Record<string, MediaOrigin>> = {
  "Solo Leveling": "manhwa",
  "Omniscient Reader's Viewpoint": "manhwa",
  "Tower of God": "manhwa",
  Noblesse: "manhwa",
  "Howl's Moving Castle": "ghibli",
  "Spirited Away": "ghibli",
  "Princess Mononoke": "ghibli",
  Berserk: "manga",
  Vagabond: "manga",
};

const CORE_ULTRA_IDS = new Set([
  "gojo",
  "frieren",
  "levi",
  "makima",
  "toji",
  "killua",
  "sukuna",
  "jinwoo",
  "yuta",
  "zerotwo",
  "denji",
  "guts",
  "luffy",
  "zoro",
  "itachi",
  "kakashi",
  "eren",
  "mikasa",
  "light",
  "lawliet",
  "lelouch",
  "kaneki",
  "ichigo",
  "aizen",
  "tanjiro",
  "gon",
  "kurapika",
  "hisoka",
  "dokja",
  "violet",
  "howl",
  "haku",
  "musashi",
  "alucard",
  "gilgamesh",
  "mob",
  "kinji_hakari",
  "yoruichi_shihouin",
  "michael_kaiser",
  "esdeath",
  "pain_nagato",
  "secre_swallowtail",
  "taro_sakamoto",
  "yoichi_nagumo",
  "rion_akao",
  "osaragi",
]);

const MEDIA_PALETTES: Readonly<Record<MediaOrigin, Array<{ scene: BgScene; colors: [string, string, string] }>>> = {
  anime: [
    { scene: "void_sky", colors: ["#0E1630", "#1E3060", "#42E8FF"] },
    { scene: "crimson_domain", colors: ["#21080E", "#4D111C", "#FF4A4A"] },
    { scene: "indigo_mist", colors: ["#13162B", "#262D54", "#6CE0E8"] },
    { scene: "cherry_dusk", colors: ["#26101B", "#52203A", "#F9A8D4"] },
  ],
  manga: [
    { scene: "eclipse_cliff", colors: ["#1C0A0E", "#421418", "#E0513A"] },
    { scene: "wall_dusk", colors: ["#18181B", "#323338", "#D4D4D8"] },
    { scene: "blood_moon", colors: ["#1F090E", "#4A121C", "#EF4444"] },
  ],
  manhwa: [
    { scene: "shadow_dungeon", colors: ["#110E24", "#251E4A", "#8C5EFF"] },
    { scene: "storm_grid", colors: ["#0B1530", "#18326B", "#60A5FA"] },
    { scene: "moon_shrine", colors: ["#0D1A26", "#1D3652", "#38BDF8"] },
  ],
  manhua: [
    { scene: "moon_shrine", colors: ["#0F1A24", "#1E3B4A", "#5EFCE8"] },
    { scene: "sunset_city", colors: ["#26150E", "#522E19", "#F5C84C"] },
    { scene: "starry_meadow", colors: ["#0E2418", "#1E4D32", "#4ADE80"] },
  ],
  comics: [
    { scene: "sunset_city", colors: ["#290F12", "#5C1E24", "#FACC15"] },
    { scene: "storm_grid", colors: ["#0D1833", "#1A3263", "#60A5FA"] },
    { scene: "crimson_domain", colors: ["#1C060A", "#4A0E17", "#E11D48"] },
    { scene: "wall_dusk", colors: ["#181B24", "#2F3647", "#94A3B8"] },
  ],
  ghibli: [
    { scene: "starry_meadow", colors: ["#14203B", "#263B5E", "#7BE8B4"] },
    { scene: "moon_shrine", colors: ["#0B1F1D", "#19423D", "#2DD4BF"] },
  ],
};

function hashSlug(slug: string): number {
  let h = 2166136261;
  for (let i = 0; i < slug.length; i += 1) {
    h ^= slug.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hydrateCoreCharacter(ch: CharacterDef): CharacterDef {
  const backfill = EXPANDED_DATA.existingPortraitBackfill?.[ch.id];
  const portraitUrl = ch.portraitUrl || backfill?.img || "";
  const mediaOrigin: MediaOrigin = CORE_MEDIA_BY_SERIES[ch.series] ?? "anime";
  const favs = backfill?.favs ?? (CORE_ULTRA_IDS.has(ch.id) ? 24_000 : 5_500);
  const popularityTier: PopularityTier = CORE_ULTRA_IDS.has(ch.id) ? "ultra_popular" : "popular";
  return {
    ...ch,
    portraitUrl,
    mediaOrigin,
    popularityTier,
    popularityScore: favs,
  };
}

const BUNDLED_EXPANDED_PORTRAIT_OVERRIDES: Readonly<Record<string, string>> = {
  manjirou_sano: "/portraits/manjirou_sano.png",
  rias_gremory: "/portraits/rias_gremory.png",
  naruto_uzumaki: "/portraits/naruto_uzumaki.jpg",
  marin_kitagawa: "/portraits/marin_kitagawa.jpg",
  yami_sukehiro: "/portraits/yami_sukehiro.jpg",
};

const BUNDLED_EXPANDED_RELEASE_AT_OVERRIDES: Readonly<Record<string, number>> = {
  // Releases in 35 days (Jan 27, 2027 15:15 +08:00)
  rias_gremory: Date.UTC(2027, 0, 27, 7, 15, 0),
};

function hydrateExpandedCharacter(row: ExpandedRosterTuple): CharacterDef {
  const [id, name, series, mediaOrigin, popularityTier, popularityScore, rawPortraitUrl] = row;
  const portraitUrl = BUNDLED_EXPANDED_PORTRAIT_OVERRIDES[id] ?? rawPortraitUrl;
  const releaseAt = BUNDLED_EXPANDED_RELEASE_AT_OVERRIDES[id];
  const palettes = MEDIA_PALETTES[mediaOrigin] ?? MEDIA_PALETTES.anime;
  const pal = palettes[hashSlug(id) % palettes.length];
  return {
    id,
    name,
    shortName: name.toUpperCase().slice(0, 22),
    series,
    portraitUrl,
    bgScene: pal.scene,
    bgColors: pal.colors,
    mediaOrigin,
    popularityTier,
    popularityScore,
    ...(releaseAt ? { releaseAt } : {}),
  };
}

export const CHARACTERS: CharacterDef[] = [
  ...CORE_CHARACTERS_BASE.map(hydrateCoreCharacter),
  ...(EXPANDED_DATA.expanded ?? []).map(hydrateExpandedCharacter),
];

export const SOVEREIGN_RELIQUARY_CHARACTER_IDS = [
  "ciel",
  "vanitas",
  "howl",
  "alucard",
  "kaneki",
  "raizel",
  "dokja",
  "violet",
  "gilgamesh",
  "haku",
  "baam",
  "mob",
  "musashi",
  "joonghyuk",
  "kaonashi",
  "kusuriuri",
  "sesshomaru",
  "san",
] as const;

export const CORE_BUNDLED_CHARACTER_IDS = [
  "gojo",
  "frieren",
  "levi",
  "makima",
  "toji",
  "killua",
  "sukuna",
  "jinwoo",
  "yuta",
  "zerotwo",
  "denji",
  "guts",
] as const;

export const KAGERA_DEC_2026_ID = "kagera_dec_2026";

export const LIMITED_CHARACTERS: CharacterDef[] = [
  {
    id: KAGERA_DEC_2026_ID,
    name: "KAGERA",
    shortName: "KAGERA",
    series: "Limited Time Edition",
    portraitUrl: "/brand/kagera-logo-2d-1024.png",
    bgScene: "crimson_domain",
    bgColors: ["#07080C", "#120B12", "#E03A4E"],
    limitedEdition: {
      editionLabel: "December 2026",
      badge: "LIMITED",
      startsAt: Date.UTC(2026, 11, 1, 0, 0, 0),
      endsAt: Date.UTC(2027, 0, 1, 0, 0, 0),
      hideStarsAndPrint: true,
    },
  },
];

export const ALL_CHARACTERS: CharacterDef[] = [...CHARACTERS, ...LIMITED_CHARACTERS];

export const LEGACY_CHARACTER_ID_ALIASES: Readonly<Record<string, string>> = {
  sukuna_133701: "sukuna",
  tanjirou_kamado: "tanjiro",
  luffy_monkey: "luffy",
  touji_fushiguro: "toji",
  ace_portgas: "ace",
  shinobu_kochou: "shinobu",
  lucy_284157: "lucy",
  thorfinn_karlsefni: "thorfinn",
};

const CHARACTER_BY_ID = new Map<string, CharacterDef>(
  ALL_CHARACTERS.map((c) => [c.id, c])
);

export function resolveCanonicalCharacterId(id: string): string {
  return LEGACY_CHARACTER_ID_ALIASES[id] ?? id;
}

export function getCharacterById(id: string): CharacterDef {
  const canonicalId = resolveCanonicalCharacterId(id);
  const found = CHARACTER_BY_ID.get(canonicalId);
  if (found) return found;
  // Never silently impersonate CHARACTERS[0] (Satoru Gojo) when an ID is unrecognized!
  return {
    id: canonicalId || "unknown_character",
    name: "Unknown Character",
    shortName: "UNKNOWN",
    series: "KAGERA Archive",
    portraitUrl: "",
    bgScene: "void_sky",
    bgColors: ["#12141E", "#1E2232", "#94A3B8"],
    mediaOrigin: "anime",
    popularityTier: "unpopular",
    popularityScore: 1,
  };
}

export function getRosterBreakdownByTier(): Record<PopularityTier, number> {
  const counts: Record<PopularityTier, number> = {
    ultra_popular: 0,
    popular: 0,
    moderate: 0,
    unpopular: 0,
    very_unpopular: 0,
  };
  for (const ch of CHARACTERS) {
    const t: PopularityTier = ch.popularityTier ?? "moderate";
    counts[t] += 1;
  }
  return counts;
}

export function getRosterBreakdownByMedia(): Record<MediaOrigin, number> {
  const counts: Record<MediaOrigin, number> = {
    anime: 0,
    manga: 0,
    manhwa: 0,
    manhua: 0,
    comics: 0,
    ghibli: 0,
  };
  for (const ch of CHARACTERS) {
    const m: MediaOrigin = ch.mediaOrigin ?? "anime";
    counts[m] += 1;
  }
  return counts;
}

export function getLimitedCharacterById(id: string): CharacterDef | null {
  return LIMITED_CHARACTERS.find((c) => c.id === id) ?? null;
}

export function isLimitedEditionCharacter(charOrId: string | CharacterDef): boolean {
  const char = typeof charOrId === "string" ? getCharacterById(charOrId) : charOrId;
  return Boolean(char.limitedEdition);
}

export function isLimitedEditionActive(
  char: CharacterDef,
  now: number = Date.now()
): boolean {
  if (!char.limitedEdition) return false;
  return now >= char.limitedEdition.startsAt && now < char.limitedEdition.endsAt;
}

export function isCharacterReleased(
  charOrId: string | CharacterDef,
  now: number = Date.now()
): boolean {
  const char = typeof charOrId === "string" ? getCharacterById(charOrId) : charOrId;
  return !char.releaseAt || char.releaseAt <= now;
}

export function getReleasedCharacters(now: number = Date.now()): CharacterDef[] {
  return CHARACTERS.filter((c) => !c.releaseAt || c.releaseAt <= now);
}

export function getCharacterMonogram(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
