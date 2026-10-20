// Sample creative teardowns for the demo brand. Invented videos, invented breakdowns, illustrated frames.
// Built from the same schema, safety check, frame picker and comparison as real teardowns, so the demo
// page looks exactly like a real one.
import { cleanTeardown, formatValue, frameTimes, TeardownSchema, THEMES, type Teardown, type ThemeKey } from "../lib/teardown/schema.ts";
import { cohorts, compare, type TeardownForCompare, type VideoSales } from "../lib/teardown/compare.ts";

export type Scene = "problem" | "product" | "pump" | "apply" | "touch" | "result" | "texture" | "talking" | "unbox" | "cta" | "explainer" | "pov";
type Beat = Teardown["beats"][number] & { scene: Scene };
type V = [unknown, number?, string?];
type Tpl = { duration: number; beats: Beat[]; values: Record<ThemeKey, Record<string, V>>; summary: string; copy_this: string[] };

const b = (start: number, end: number, scene: Scene, visual: string, spoken: string | null, text: string | null, sound: string | null, key = false): Beat =>
  ({ start, end, scene, visual, spoken, on_screen_text: text, sound, key_frame: key });

const TEMPLATES: Record<string, Tpl> = {
  problem_callout: {
    duration: 24,
    beats: [
      b(0, 1.2, "problem", "Tight, dry-looking cheek in close-up, bathroom light", "Dry by noon?", "Dry by noon?", "Upbeat track starts", true),
      b(1.2, 3, "product", "Hand brings the serum bottle into frame, label to camera", "Watch this.", null, null, true),
      b(3, 7.5, "pump", "One pump onto fingertips, close-up", "One pump, that's it.", "1 pump", "Pump click"),
      b(7.5, 13, "apply", "Presses serum into both cheeks, talking to camera", "Press it in. It sinks in fast and there's no fragrance.", "fragrance-free", null, true),
      b(13, 18, "touch", "Touch test on the cheek, smiles", "Not sticky at all.", "not sticky ✓", null),
      b(18, 24, "cta", "Holds bottle, points down to the orange cart", "It's in the orange cart.", "Tap the cart 🛒", "Music swells", true),
    ],
    values: {
      hook: { product_first_s: [1.4, 1.4, "Bottle enters the frame"], brand_first_s: [2.1, 2.1, "Label 'Dew Drop' readable"], first_words_s: [0.2, 0.2, "Says 'Dry by noon?'"],
        first_line: ["Dry by noon?", 0.2, "Opening line"], first_text: ["Dry by noon?", 0.1, "White caption at the top"], text_by_2s: [true, 0.1, "Caption 'Dry by noon?'"],
        face_first_frame: [false, 0, "First frame is a cheek close-up, no face"], motion_first_second: [true, 0.5, "Camera pulls back from the cheek"], opener: ["problem", 0.2, "Calls out midday dryness"] },
      structure: { hook_ends_s: [3, 3, "Pump close-up starts"], close_starts_s: [18, 18, "Turns to the call to action"], narrative: ["problem_solution", 0.2, "Dry skin → serum → comfortable skin"],
        product_shots: [4, 1.4, "Bottle, pump, cheeks, bottle again"], product_on_screen_share: [0.7, 3, "Product in hand for most of the video"], brand_in_body: [true, 9, "Label turned to camera mid-video"],
        cta: ["orange_cart", 18.3, "Points to the orange cart"], cta_s: [18.3, 18.3, "'It's in the orange cart'"] },
      stimulation: { cuts_per_10s: [3.5, 7.5, "Cut to the application shot"], transitions: [["jump_cut"], 3, "Jump cut into the pump close-up"], camera_movement: ["handheld", 0.5, "Handheld selfie"],
        text_coverage: [0.7, 13, "Caption on screen most of the time"], text_overlays: [4, 18, "Fourth caption 'Tap the cart'"], emojis_stickers: [true, 18, "Cart emoji"], pattern_breaks: [3, 13, "Cut to touch test"] },
      sound: { audio: ["talking_to_camera", 7.5, "Talks to camera over music"], words_per_minute: [168, 7.5, "Quick, conversational pace"], music_mood: ["upbeat", 0, "Upbeat track"],
        music_tempo: ["medium", 0, "Mid-tempo beat"], sound_off_ok: [true, 13, "Captions carry each point"], cuts_on_beat: [false, 3, "Cuts follow speech, not the beat"], sound_effects: [true, 3, "Pump click"] },
      tiktok_first: { feel: ["native", 0, "Phone selfie, captions, bathroom"], talks_to_camera: [true, 7.5, "Speaks to camera"], features: [["native_captions"], 0.1, "TikTok-style captions"],
        full_vertical: [true, 0, "Filmed vertical, full screen"], safe_zone_ok: [true, 0.1, "Caption in the upper third"], creator_on_screen_share: [0.55, 7.5, "Creator on screen from 7.5s"] },
      production: { polish: ["lo_fi", 0, "Phone video"], lighting: ["natural", 0, "Window light"], camera: ["selfie", 0, "Selfie camera"], setting: ["bathroom", 0, "Bathroom mirror"],
        texture_closeup: [true, 3, "Pump onto fingertips"], on_skin_demo: [true, 7.5, "Pressed into cheeks"], people: [1, 7.5, "One creator"] },
    },
    summary: "Names the problem in the first second with a caption, shows the bottle by 1.4s and keeps one claim per scene. The call to action at 18s points at the orange cart.",
    copy_this: ["Open on the problem with a caption at 0.1s", "Get the bottle on screen by 1.5s", "One pump close-up before applying (3s)", "Touch test with a 'not sticky' caption (13s)", "Point to the orange cart at the end (18s)"],
  },
  before_after: {
    duration: 28,
    beats: [
      b(0, 2, "result", "Split screen: day 1 and day 14, same light", "Day 1 versus day 14.", "Day 1 vs Day 14", "Soft piano", true),
      b(2, 6, "problem", "Day 1 close-up, flaky cheek", "This was me two weeks ago.", "day 1", null),
      b(6, 10, "product", "Shows the serum bottle to camera", "One serum, morning and night.", null, null, true),
      b(10, 16, "pump", "One pump, fingertips", null, "AM + PM", null),
      b(16, 22, "result", "Day 14 close-up, dewy cheek", "Same light, no filter.", "day 14, no filter", null, true),
      b(22, 28, "cta", "Bottle beside the face, points down", "Linked below.", "🛒 in my cart", null, true),
    ],
    values: {
      hook: { product_first_s: [6.2, 6.2, "Bottle shown"], brand_first_s: [6.8, 6.8, "Label readable"], first_words_s: [0.3, 0.3, "'Day 1 versus day 14'"], first_line: ["Day 1 versus day 14.", 0.3, "Opening line"],
        first_text: ["Day 1 vs Day 14", 0.1, "Caption"], text_by_2s: [true, 0.1, "Caption"], face_first_frame: [true, 0, "Two faces, split screen"], motion_first_second: [false, 0, "Still split screen"], opener: ["result_first", 0.1, "Shows the result first"] },
      structure: { hook_ends_s: [2, 2, "Cut to day 1"], close_starts_s: [22, 22, "Turns to the call to action"], narrative: ["before_after", 0, "Day 1 vs day 14"], product_shots: [3, 6.2, "Bottle, pump, bottle"],
        product_on_screen_share: [0.4, 6.2, "Product in the middle third"], brand_in_body: [true, 6.8, "Label to camera"], cta: ["orange_cart", 22.4, "'Linked below'"], cta_s: [22.4, 22.4, "Call to action"] },
      stimulation: { cuts_per_10s: [2.2, 6, "Cut to the bottle"], transitions: [["jump_cut", "match_cut"], 16, "Match cut day 1 → day 14"], camera_movement: ["static", 0, "Phone on a stand"],
        text_coverage: [0.6, 16, "Captions most of the time"], text_overlays: [4, 22, "Fourth caption"], emojis_stickers: [true, 22, "Cart emoji"], pattern_breaks: [2, 16, "Match cut"] },
      sound: { audio: ["voiceover", 2, "Voiceover"], words_per_minute: [130, 2, "Calm pace"], music_mood: ["calm", 0, "Soft piano"], music_tempo: ["slow", 0, "Slow"], sound_off_ok: [true, 0.1, "Captions tell the story"],
        cuts_on_beat: [false, 6, "Cuts follow the voiceover"], sound_effects: [false, 0, "No added effects"] },
      tiktok_first: { feel: ["native", 0, "Creator diary style"], talks_to_camera: [false, 2, "Voiceover only"], features: [["native_captions"], 0.1, "TikTok captions"], full_vertical: [true, 0, "Vertical"],
        safe_zone_ok: [true, 0.1, "Captions centred"], creator_on_screen_share: [0.5, 0, "Face in split screen and close-ups"] },
      production: { polish: ["mid", 0, "Tidy phone video"], lighting: ["natural", 0, "Same window light both days"], camera: ["tripod", 0, "Phone on a stand"], setting: ["vanity", 0, "Vanity"],
        texture_closeup: [true, 10, "Pump close-up"], on_skin_demo: [false, 10, "Not shown going on"], people: [1, 0, "One creator"] },
    },
    summary: "Leads with the result in a split screen, which hooks well, but the product isn't seen until 6s. Clear captions make it work with the sound off.",
    copy_this: ["Split-screen result in the first frame", "Same light for both days, say 'no filter' (16s)", "Captions for every beat"],
  },
  curiosity_gap: {
    duration: 15,
    beats: [
      b(0, 3, "texture", "Macro shot of a serum drop on glass", null, null, "Soft ASMR drips", true),
      b(3, 7, "pump", "Drop spreads across the back of a hand", null, "watch it sink in", null, true),
      b(7, 11, "product", "Bottle turns on a marble tray", null, "Dew Drop serum", null, true),
      b(11, 15, "cta", "Bottle with the orange cart button", null, "🛒", null, true),
    ],
    values: {
      hook: { product_first_s: [0.3, 0.3, "The formula itself in macro"], brand_first_s: [7.4, 7.4, "Name on screen"], text_by_2s: [false, 0, "No text until 3s"], face_first_frame: [false, 0, "Macro, no face"],
        motion_first_second: [true, 0.4, "Drop falls"], opener: ["suspense", 0.3, "Slow macro drop"] },
      structure: { hook_ends_s: [3, 3, "Cut to the hand"], close_starts_s: [11, 11, "Call to action"], narrative: ["other", 0, "Mood piece"], product_shots: [4, 0.3, "Every shot"],
        product_on_screen_share: [1, 0, "Whole video"], brand_in_body: [true, 7.4, "Name on screen"], cta: ["orange_cart", 11.2, "Cart emoji"], cta_s: [11.2, 11.2, "Call to action"] },
      stimulation: { cuts_per_10s: [2.7, 3, "Cut"], transitions: [["zoom"], 7, "Slow zoom"], camera_movement: ["push_in", 0, "Slow push-in"], text_coverage: [0.5, 3, "Short captions"],
        text_overlays: [3, 11, "Three captions"], emojis_stickers: [true, 11, "Cart emoji"], pattern_breaks: [1, 7, "Cut to the bottle"] },
      sound: { audio: ["asmr", 0, "Drip sounds"], words_per_minute: [null], music_mood: ["calm", 0, "Ambient"], music_tempo: ["slow", 0, "Slow"], sound_off_ok: [false, 0, "Relies on the sounds"],
        cuts_on_beat: [true, 3, "Cuts on the drip"], sound_effects: [true, 0.3, "Drip sound"] },
      tiktok_first: { feel: ["polished_native", 0, "Styled but phone-shot"], talks_to_camera: [false, 0, "No speaking"], features: [[], 0], full_vertical: [true, 0, "Vertical"], safe_zone_ok: [true, 3, "Captions centred"],
        creator_on_screen_share: [0.2, 3, "Only a hand"] },
      production: { polish: ["mid", 0, "Styled tabletop"], lighting: ["ring_light", 0, "Even ring light"], camera: ["tripod", 0, "Locked off"], setting: ["studio", 0, "Marble tray"],
        texture_closeup: [true, 0.3, "Macro drop"], on_skin_demo: [true, 3, "Back of the hand"], people: [0, 0, "No one on screen"] },
    },
    summary: "A strong texture hook from the first frame, but nothing tells a sound-off viewer what the product is until 7s.",
    copy_this: ["Macro texture shot in the first second", "Cut on the sound of the drip"],
  },
  tutorial_promise: {
    duration: 34,
    beats: [
      b(0, 2.5, "explainer", "Esthetician to camera, ingredient card pops up", "What niacinamide actually does, in 20 seconds.", "niacinamide, explained", null, true),
      b(2.5, 10, "explainer", "Explains with on-screen ingredient cards", "It helps your skin hold on to water and feel smoother.", "Niacinamide · Hyaluronate", null),
      b(10, 18, "product", "Picks up the serum and reads the label", "This one has both, and no fragrance.", "fragrance-free", null, true),
      b(18, 27, "apply", "Applies two drops to cheeks", "Two drops, press, done.", null, null, true),
      b(27, 34, "cta", "Holds bottle, points down", "I'll link it.", "linked in the cart", null, true),
    ],
    values: {
      hook: { product_first_s: [6.4, 6.4, "Bottle visible on the shelf behind"], brand_first_s: [10.6, 10.6, "Reads the label"], first_words_s: [0.1, 0.1, "Starts talking at once"],
        first_line: ["What niacinamide actually does, in 20 seconds.", 0.1, "Opening line"], first_text: ["niacinamide, explained", 0.3, "Caption"], text_by_2s: [true, 0.3, "Caption"],
        face_first_frame: [true, 0, "Esthetician to camera"], motion_first_second: [true, 0.4, "Card pops in"], opener: ["question", 0.1, "Promises an answer"] },
      structure: { hook_ends_s: [2.5, 2.5, "Explanation begins"], close_starts_s: [27, 27, "Call to action"], narrative: ["tutorial", 2.5, "Explainer"], product_shots: [3, 10, "Label, drops, bottle"],
        product_on_screen_share: [0.45, 10, "From 10s"], brand_in_body: [true, 10.6, "Reads the label"], cta: ["orange_cart", 27.5, "Points to the cart"], cta_s: [27.5, 27.5, "'I'll link it'"] },
      stimulation: { cuts_per_10s: [2.4, 10, "Cut to the product"], transitions: [["jump_cut"], 10, "Jump cut"], camera_movement: ["static", 0, "Tripod"], text_coverage: [0.8, 2.5, "Cards and captions"],
        text_overlays: [5, 27, "Five captions"], emojis_stickers: [false, 0, "None"], pattern_breaks: [2, 10, "Cut to the product"] },
      sound: { audio: ["talking_to_camera", 0.1, "Talks throughout"], words_per_minute: [182, 2.5, "Fast, dense"], music_mood: ["none", 0, "No music"], music_tempo: ["none", 0, "No music"],
        sound_off_ok: [true, 2.5, "Cards carry the points"], cuts_on_beat: [false, 0, "No music"], sound_effects: [true, 0.4, "Pop as cards appear"] },
      tiktok_first: { feel: ["native", 0, "Expert talking to camera"], talks_to_camera: [true, 0.1, "Yes"], features: [["green_screen", "native_captions"], 2.5, "Green-screen ingredient cards"],
        full_vertical: [true, 0, "Vertical"], safe_zone_ok: [false, 2.5, "One card sits under the like button"], creator_on_screen_share: [0.9, 0, "Most of the video"] },
      production: { polish: ["mid", 0, "Tidy phone video"], lighting: ["ring_light", 0, "Ring light"], camera: ["tripod", 0, "Tripod"], setting: ["vanity", 0, "Clinic-style desk"],
        texture_closeup: [false, 18, "No macro"], on_skin_demo: [true, 18, "Applies to cheeks"], people: [1, 0, "One expert"] },
    },
    summary: "Credible and clear, with captions throughout, but the product isn't the hero until 10s and one card sits under TikTok's buttons.",
    copy_this: ["Promise a quick answer in the first line", "Ingredient cards on green screen (2.5s)"],
  },
  question: {
    duration: 41,
    beats: [
      b(0, 4, "talking", "Creator sits down and says hi", "Okay so, is it worth twenty-eight dollars?", null, "Background chatter", true),
      b(4, 14, "talking", "Talks about her routine, product off screen", "So I've been using this for about a month, and honestly…", null, null),
      b(14, 22, "product", "Finally holds up the bottle", "This is the one.", null, null, true),
      b(22, 34, "talking", "Pros and cons to camera", "It's nice, it's light. I wish it was bigger.", "pros / cons", null, true),
      b(34, 41, "cta", "Says 'link in bio'", "Link's in my bio.", null, null, true),
    ],
    values: {
      hook: { product_first_s: [14.2, 14.2, "Bottle first shown"], brand_first_s: [15, 15, "Label readable"], first_words_s: [0.8, 0.8, "Starts speaking"],
        first_line: ["Okay so, is it worth twenty-eight dollars?", 0.8, "Opening line"], first_text: ["pros / cons", 22, "First caption only at 22s"], text_by_2s: [false, 0, "No text"],
        face_first_frame: [true, 0, "Face to camera"], motion_first_second: [true, 0.3, "Sits down"], opener: ["question", 0.8, "Asks a question"] },
      structure: { hook_ends_s: [4, 4, "Routine talk"], close_starts_s: [34, 34, "Wrap-up"], narrative: ["review", 4, "Review"], product_shots: [1, 14.2, "One shot"],
        product_on_screen_share: [0.25, 14.2, "From 14s"], brand_in_body: [false, 22, "Not shown again"], cta: ["link_in_bio", 34.5, "'Link's in my bio'"], cta_s: [34.5, 34.5, "Call to action"] },
      stimulation: { cuts_per_10s: [1, 14, "One cut"], transitions: [["jump_cut"], 14, "Jump cut"], camera_movement: ["static", 0, "Static"], text_coverage: [0.15, 22, "One caption"],
        text_overlays: [1, 22, "One caption"], emojis_stickers: [false, 0, "None"], pattern_breaks: [1, 14, "Bottle appears"] },
      sound: { audio: ["talking_to_camera", 0.8, "Talks throughout"], words_per_minute: [128, 4, "Slow, rambling"], music_mood: ["none", 0, "No music"], music_tempo: ["none", 0, "No music"],
        sound_off_ok: [false, 4, "No captions for the first 22s"], cuts_on_beat: [false, 0, "No music"], sound_effects: [false, 0, "None"] },
      tiktok_first: { feel: ["native", 0, "Sit-down chat"], talks_to_camera: [true, 0.8, "Yes"], features: [[], 0], full_vertical: [true, 0, "Vertical"], safe_zone_ok: [true, 22, "Caption centred"],
        creator_on_screen_share: [0.95, 0, "Whole video"] },
      production: { polish: ["lo_fi", 0, "Phone video"], lighting: ["dim", 0, "Evening lamp"], camera: ["selfie", 0, "Selfie"], setting: ["bedroom", 0, "Bedroom"],
        texture_closeup: [false, 14, "No close-up"], on_skin_demo: [false, 14, "Not applied"], people: [1, 0, "One creator"] },
    },
    summary: "A slow sit-down review: the product appears at 14s, there are no captions for 22s, and the call to action sends viewers to the bio instead of the cart.",
    copy_this: [],
  },
  other: {
    duration: 30,
    beats: [
      b(0, 5, "unbox", "Box on the bed, hands open it", null, null, "Trending sound", true),
      b(5, 12, "unbox", "Pulls out tissue paper, then the serum", null, "PR haul!!", null, true),
      b(12, 22, "unbox", "Lines up five products from different brands", null, null, null, true),
      b(22, 30, "unbox", "Fans the products at the camera", null, "✨", null, true),
    ],
    values: {
      hook: { product_first_s: [5.6, 5.6, "Serum comes out of the box"], brand_first_s: [6.4, 6.4, "Label visible"], text_by_2s: [false, 0, "No text until 5s"], face_first_frame: [false, 0, "Hands and box only"],
        motion_first_second: [true, 0.2, "Hands open the box"], opener: ["trend", 0, "Trending sound unboxing"] },
      structure: { hook_ends_s: [5, 5, "Product reveal"], close_starts_s: [22, 22, "Fan of products"], narrative: ["list", 12, "Haul"], product_shots: [2, 5.6, "Out of the box, in the line-up"],
        product_on_screen_share: [0.3, 5.6, "Shares screen with other brands"], brand_in_body: [false, 12, "Lost among other brands"], cta: ["none", 22, "No call to action"], cta_s: [null] },
      stimulation: { cuts_per_10s: [2, 5, "Cut"], transitions: [["jump_cut"], 5, "Jump cut"], camera_movement: ["handheld", 0, "Handheld"], text_coverage: [0.2, 5, "Short captions"],
        text_overlays: [2, 22, "Two captions"], emojis_stickers: [true, 22, "Sparkles"], pattern_breaks: [1, 12, "Line-up"] },
      sound: { audio: ["trending_sound", 0, "Trending sound only"], words_per_minute: [null], music_mood: ["playful", 0, "Playful"], music_tempo: ["fast", 0, "Fast"], sound_off_ok: [false, 0, "Nothing says what the product is"],
        cuts_on_beat: [true, 5, "Cuts on the beat"], sound_effects: [false, 0, "None"] },
      tiktok_first: { feel: ["native", 0, "Haul video"], talks_to_camera: [false, 0, "No"], features: [["trending_effect"], 0, "Trending sound"], full_vertical: [true, 0, "Vertical"], safe_zone_ok: [true, 5, "Captions centred"],
        creator_on_screen_share: [0.1, 0, "Only hands"] },
      production: { polish: ["lo_fi", 0, "Phone video"], lighting: ["natural", 0, "Daylight"], camera: ["handheld", 0, "Handheld"], setting: ["bedroom", 0, "Bed"],
        texture_closeup: [false, 5.6, "No texture shot"], on_skin_demo: [false, 5.6, "Not applied"], people: [1, 0, "One pair of hands"] },
    },
    summary: "Big reach but the serum is one of five products, never applied and never explained. There's no call to action, so views don't turn into sales.",
    copy_this: [],
  },
  pov: {
    duration: 18,
    beats: [
      b(0, 2, "pov", "POV caption over a mirror shot", null, "POV: your serum finally sinks in", "Trending sound", true),
      b(2, 6, "product", "Serum taken off the shelf", null, null, null, true),
      b(6, 12, "apply", "Applies and pats in, GRWM style", null, "no sticky layer", null, true),
      b(12, 18, "cta", "Finished look, taps the cart", null, "🛒", null, true),
    ],
    values: {
      hook: { product_first_s: [2.6, 2.6, "Serum off the shelf"], brand_first_s: [3, 3, "Label"], text_by_2s: [true, 0.1, "POV caption"], face_first_frame: [true, 0, "Mirror reflection"],
        motion_first_second: [true, 0.4, "Turns to the mirror"], opener: ["trend", 0.1, "POV format"], first_text: ["POV: your serum finally sinks in", 0.1, "Caption"] },
      structure: { hook_ends_s: [2, 2, "Product"], close_starts_s: [12, 12, "Finished look"], narrative: ["routine", 2, "GRWM"], product_shots: [3, 2.6, "Shelf, hands, cart"],
        product_on_screen_share: [0.55, 2.6, "Most of the middle"], brand_in_body: [true, 6.5, "Label visible while applying"], cta: ["orange_cart", 12.5, "Taps the cart"], cta_s: [12.5, 12.5, "Call to action"] },
      stimulation: { cuts_per_10s: [3.3, 2, "Cut"], transitions: [["whip"], 6, "Whip pan"], camera_movement: ["handheld", 0, "Handheld"], text_coverage: [0.6, 0.1, "Captions"],
        text_overlays: [3, 12, "Three captions"], emojis_stickers: [true, 12, "Cart emoji"], pattern_breaks: [2, 6, "Whip pan"] },
      sound: { audio: ["trending_sound", 0, "Trending sound"], words_per_minute: [null], music_mood: ["playful", 0, "Playful"], music_tempo: ["fast", 0, "Fast"], sound_off_ok: [true, 0.1, "Captions carry it"],
        cuts_on_beat: [true, 2, "Cuts on the beat"], sound_effects: [false, 0, "None"] },
      tiktok_first: { feel: ["native", 0, "POV trend"], talks_to_camera: [false, 0, "No"], features: [["trending_effect", "native_captions"], 0.1, "POV format and captions"], full_vertical: [true, 0, "Vertical"],
        safe_zone_ok: [true, 0.1, "Caption top-centre"], creator_on_screen_share: [0.7, 0, "In the mirror"] },
      production: { polish: ["lo_fi", 0, "Phone video"], lighting: ["natural", 0, "Daylight"], camera: ["handheld", 0, "Handheld"], setting: ["bathroom", 0, "Bathroom mirror"],
        texture_closeup: [false, 6, "No macro"], on_skin_demo: [true, 6, "Pats in"], people: [1, 0, "One creator"] },
    },
    summary: "Fast, native and readable with the sound off; the product lands at 2.6s. A texture close-up would make the 'no sticky layer' point land harder.",
    copy_this: ["POV caption in the first frame", "Whip pan into the application (6s)"],
  },
};
TEMPLATES.question_review = TEMPLATES.question;

const round1 = (x: number) => Math.round(x * 10) / 10;

/** One teardown from a template, nudged per video so numbers vary a little. */
function fromTemplate(tpl: Tpl, rand: () => number): { teardown: Teardown; scenes: Beat[] } {
  void rand; // numbers stay exactly as written so summaries and points always agree
  const themes: Record<string, Record<string, unknown>> = {};
  for (const theme of THEMES) {
    const vals = tpl.values[theme.key] ?? {};
    const r: Record<string, unknown> = {};
    const evidence: { point: string; at: number; what: string }[] = [];
    for (const a of theme.attrs) {
      // Every template entry is [value, second, what happens]; a missing entry means "not seen".
      const [v, at, what] = (vals[a.key] ?? [undefined]) as [unknown, number?, string?];
      let value: unknown = v === undefined ? (a.kind === "enums" ? [] : null) : v;
      if (typeof value === "number" && a.kind === "seconds") value = Math.min(value, tpl.duration);
      r[a.key] = value;
      const filled = value !== null && !(Array.isArray(value) && value.length === 0);
      if (filled) evidence.push({ point: a.key, at: round1(Math.min(typeof at === "number" ? (a.kind === "seconds" ? (value as number) : at) : 0, tpl.duration)), what: what ?? `${a.label}: ${formatValue(a, value)}` });
    }
    r.evidence = evidence;
    themes[theme.key] = r;
  }
  const beats = tpl.beats.map(({ scene: _s, ...rest }) => { void _s; return rest; });
  const parsed = TeardownSchema.parse({
    duration_s: tpl.duration, language: "en", transcript: tpl.beats.map((x) => x.spoken).filter(Boolean).join(" "),
    beats, ...themes, summary: tpl.summary, copy_this: tpl.copy_this,
  });
  return { teardown: cleanTeardown(parsed).teardown, scenes: tpl.beats };
}

export type DemoVideo = VideoSales & { product_id: string; product: string; hook_type: string };
export type FrameSpec = { teardownId: string; n: number; at: number; scene: Scene; text: string | null; product: string; creator: string | null };

export function demoTeardowns(videos: DemoVideo[], ids: () => string, org: string, at: (offset: number, hour?: number) => string, rand: () => number) {
  // A realistic mix: best sellers across several styles, weaker videos that aren't all the same style.
  const per1k = (v: DemoVideo) => (v.views ? v.gmv_usd / v.views : 0);
  const plan: [string, "top" | "weak"][] = [
    ["problem_callout", "top"], ["problem_callout", "top"], ["before_after", "top"], ["tutorial_promise", "top"], ["pov", "top"], ["curiosity_gap", "top"],
    ["other", "weak"], ["other", "weak"], ["question", "weak"], ["curiosity_gap", "weak"],
  ];
  const c = new Map<string, "top" | "weak">();
  for (const [hook, cohort] of plan) {
    const pool = videos.filter((v) => v.hook_type === hook && !c.has(v.video_ref) && v.views >= 1000);
    const pickV = cohort === "top" ? pool.sort((a, b) => b.gmv_usd - a.gmv_usd)[0] : pool.sort((a, b) => per1k(a) - per1k(b))[0];
    if (pickV) c.set(pickV.video_ref, cohort);
  }
  void cohorts;
  const chosen = videos.filter((v) => c.has(v.video_ref)).sort((a, b) => (c.get(a.video_ref) === c.get(b.video_ref) ? b.gmv_usd - a.gmv_usd : c.get(a.video_ref) === "top" ? -1 : 1));
  const runId = ids();
  const rows: Record<string, unknown>[] = [];
  const frames: Record<string, unknown>[] = [];
  const specs: FrameSpec[] = [];
  const forCompare: TeardownForCompare[] = [];
  for (const v of chosen) {
    const tpl = TEMPLATES[v.hook_type] ?? TEMPLATES.problem_callout;
    const { teardown: t, scenes } = fromTemplate(tpl, rand);
    const id = ids();
    const themes = Object.fromEntries(THEMES.map((th) => [th.key, (t as Record<string, unknown>)[th.key]]));
    rows.push({
      org_id: org, id, run_id: runId, video_ref: v.video_ref, tiktok_id: v.tiktok_id, creator: v.creator, caption: v.caption, product_id: v.product_id,
      views: v.views, gmv_usd: v.gmv_usd, cohort: c.get(v.video_ref), status: "completed", version: 1, model: "gemini-3.8-flash",
      duration_s: t.duration_s, language: t.language, transcript: t.transcript, beats: t.beats, themes, summary: t.summary, copy_this: t.copy_this,
      dropped: [], cost_usd: 0, created_at: at(-2, 10), completed_at: at(-2, 10),
    });
    forCompare.push({ video_ref: v.video_ref, themes: themes as TeardownForCompare["themes"] });
    frameTimes(t, 6).forEach((s, n) => {
      const beat = scenes.find((x) => s >= x.start && s < x.end) ?? scenes[scenes.length - 1];
      frames.push({ org_id: org, teardown_id: id, n, at_s: s, storage_path: `${org}/${id}/${n}.jpg` });
      specs.push({ teardownId: id, n, at: s, scene: beat.scene, text: beat.on_screen_text, product: v.product, creator: v.creator });
    });
  }
  const findings = compare(forCompare, c);
  const run = { org_id: org, id: runId, status: "completed", planned: rows.length, done: rows.length, failed: 0, findings, cost_usd: 0, created_at: at(-2, 9), completed_at: at(-2, 10) };
  return { run, rows, frames, specs };
}
