// The emoji picker's list. Only the picker's popover imports this module, and only dynamically, so it is a chunk
// of its own that is fetched when the picker first opens.
export interface Emoji {
  char: string;
  /** The shortcode, as on GitHub (`:rocket:`), without the colons. */
  name: string;
  keywords: string;
}

// One entry per line: the character, its shortcode, then keywords.
const RAW = `
😀 grinning happy smile face
😃 smiley happy joy
😄 smile happy grin laugh
😁 grin beaming teeth
😆 laughing happy satisfied
😅 sweat_smile nervous relief
😂 joy laugh tears funny
🤣 rofl rolling laugh funny
🙂 slightly_smiling_face smile
🙃 upside_down silly
😉 wink flirt
😊 blush happy shy
😇 innocent angel halo
🥰 smiling_face_with_hearts love adore
😍 heart_eyes love crush
🤩 star_struck excited wow
😘 kissing_heart kiss love
😋 yum tasty delicious
😛 stuck_out_tongue playful
😜 stuck_out_tongue_winking_eye silly joke
🤪 zany crazy wild
🤔 thinking hmm wonder
🤨 raised_eyebrow doubt skeptical
😐 neutral_face meh
😑 expressionless blank
😶 no_mouth silent
😏 smirk sly
😒 unamused bored
🙄 roll_eyes annoyed
😬 grimacing awkward
😌 relieved calm
😔 pensive sad
😴 sleeping tired zzz
😷 mask sick ill
🤒 thermometer_face fever sick
🤕 head_bandage hurt injured
🤢 nauseated sick
🤮 vomiting sick
🥵 hot_face heat
🥶 cold_face freezing
🤯 exploding_head mind_blown shocked
🥳 partying_face party celebrate
😎 sunglasses cool
🤓 nerd glasses geek
😕 confused puzzled
😟 worried concerned
😮 open_mouth surprised wow
😲 astonished shocked
😳 flushed embarrassed
🥺 pleading begging
😢 cry sad tear
😭 sob crying sad
😱 scream fear shocked
😖 confounded frustrated
😞 disappointed sad
😤 triumph proud huffing
😡 rage angry mad
😠 angry mad
🤬 cursing swearing angry
💀 skull dead danger
💩 poop hankey
🤡 clown
👻 ghost halloween
👽 alien ufo
🤖 robot machine bot
😺 smiley_cat cat happy
🙈 see_no_evil monkey
🙉 hear_no_evil monkey
🙊 speak_no_evil monkey
👋 wave hello goodbye hi
🤚 raised_back_of_hand stop
✋ hand stop high_five
🖖 vulcan_salute spock
👌 ok_hand perfect
✌️ v victory peace
🤞 crossed_fingers luck hope
🤟 love_you_gesture
🤘 metal rock
👈 point_left
👉 point_right
👆 point_up
👇 point_down
👍 thumbsup +1 yes approve like
👎 thumbsdown -1 no disapprove dislike
✊ fist power
👊 punch fist bump
👏 clap applause bravo
🙌 raised_hands celebrate hooray
👐 open_hands
🤝 handshake deal agreement
🙏 pray thanks please hope
✍️ writing_hand write
💪 muscle strong flex
🧠 brain mind smart
👀 eyes look see watching
👁️ eye see
👂 ear listen
👃 nose smell
👄 lips mouth
🧑 person adult
👶 baby child
👨 man male
👩 woman female
🧑‍💻 technologist developer coder
🧑‍🏫 teacher
🧑‍🔬 scientist
🧑‍🎨 artist
🦸 superhero hero
🧙 mage wizard magic
🧚 fairy
🧛 vampire
🧟 zombie
💃 dancer dance
🕺 man_dancing dance
🏃 runner run
🚶 walking walk
🧘 yoga meditation calm
❤️ heart love red
🧡 orange_heart
💛 yellow_heart
💚 green_heart
💙 blue_heart
💜 purple_heart
🖤 black_heart
🤍 white_heart
💔 broken_heart sad
💕 two_hearts love
💖 sparkling_heart love
💯 100 score perfect
💢 anger
💥 boom collision bang
💫 dizzy star
💦 sweat_drops water
💨 dash fast wind
💬 speech_balloon comment chat
💭 thought_balloon thinking
💤 zzz sleep
🔥 fire hot lit flame
✨ sparkles shiny new magic
⭐ star favorite
🌟 star2 glowing
💡 bulb idea light
🎉 tada party celebrate hooray
🎊 confetti_ball party
🎈 balloon party
🎁 gift present
🏆 trophy win prize
🥇 first_place gold winner
🥈 second_place silver
🥉 third_place bronze
🎯 dart target goal bullseye
🎮 video_game gaming
🎲 game_die dice random
🧩 jigsaw puzzle piece
🎵 musical_note music
🎶 notes music
🎤 microphone sing
🎧 headphones music
📷 camera photo
🎬 clapper movie film
📺 tv television
📻 radio
📱 iphone phone mobile
💻 computer laptop
🖥️ desktop_computer
⌨️ keyboard typing
🖱️ mouse computer
🖨️ printer
💾 floppy_disk save
💿 cd disc
📀 dvd
🔋 battery power
🔌 electric_plug power
🔦 flashlight
🕯️ candle
📡 satellite_antenna
📚 books library reading
📖 book open reading
📝 memo note write pencil
✏️ pencil write
🖊️ pen write
📌 pushpin pin
📍 round_pushpin location
📎 paperclip attachment
🔗 link chain url
📁 file_folder directory
📂 open_file_folder
🗂️ card_index_dividers
🗒️ spiral_notepad notes
📅 date calendar
📆 calendar
📊 bar_chart chart stats
📈 chart_with_upwards_trend growth up
📉 chart_with_downwards_trend down
📋 clipboard list
🗑️ wastebasket trash delete
🔒 lock secure private
🔓 unlock open
🔑 key password
🔍 mag search find
🔎 mag_right search zoom
🔧 wrench tool fix
🔨 hammer build tool
🛠️ hammer_and_wrench tools
⚙️ gear settings cog
🧰 toolbox
🔬 microscope science
🔭 telescope
💊 pill medicine
🧪 test_tube experiment
🧬 dna
⚗️ alembic chemistry
🚀 rocket launch space ship fast
✈️ airplane flight travel
🚗 car automobile
🚕 taxi
🚌 bus
🚂 train
🚲 bike bicycle
🚢 ship boat
⛵ sailboat
🏠 house home
🏢 office building
🏥 hospital
🏫 school
🏭 factory
⛪ church
🗽 statue_of_liberty
🌍 earth_africa world globe
🌎 earth_americas world
🌏 earth_asia world
🌙 crescent_moon moon night
☀️ sunny sun weather
⛅ partly_sunny cloud sun
☁️ cloud weather
🌧️ rain weather
⛈️ thunder_cloud_and_rain storm
❄️ snowflake cold winter
🌈 rainbow
⚡ zap lightning bolt fast
🌊 ocean wave water
🌱 seedling plant new growth
🌲 evergreen_tree tree
🌳 deciduous_tree tree
🌴 palm_tree tropical
🌵 cactus desert
🌷 tulip flower
🌹 rose flower
🌻 sunflower flower
🍀 four_leaf_clover luck
🍁 maple_leaf autumn
🍎 apple fruit red
🍏 green_apple fruit
🍊 tangerine orange fruit
🍋 lemon fruit
🍌 banana fruit
🍉 watermelon fruit
🍇 grapes fruit
🍓 strawberry fruit
🍒 cherries fruit
🍑 peach fruit
🥑 avocado
🍅 tomato
🥕 carrot
🌽 corn
🍞 bread
🧀 cheese
🍕 pizza food
🍔 hamburger burger food
🍟 fries food
🌭 hotdog food
🌮 taco food
🍣 sushi food
🍜 ramen noodles
🍰 cake dessert
🍪 cookie dessert
🍫 chocolate_bar dessert
🍿 popcorn movie
🍩 doughnut donut
☕ coffee tea hot drink
🍵 tea green_tea
🍺 beer drink
🍷 wine_glass drink
🥂 clinking_glasses cheers toast
🍾 champagne celebrate
🐶 dog puppy pet
🐱 cat kitten pet
🐭 mouse
🐹 hamster
🐰 rabbit bunny
🦊 fox
🐻 bear
🐼 panda
🐨 koala
🐯 tiger
🦁 lion
🐮 cow
🐷 pig
🐸 frog
🐵 monkey
🐔 chicken
🐧 penguin
🐦 bird
🦆 duck
🦉 owl
🦄 unicorn magic
🐝 bee honey
🐛 bug insect
🦋 butterfly
🐌 snail slow
🐞 lady_beetle ladybug
🐢 turtle slow
🐍 snake python
🐙 octopus
🐠 tropical_fish
🐬 dolphin
🐳 whale
🐘 elephant
✅ white_check_mark done check yes complete
❌ x cross no wrong delete
❎ negative_squared_cross_mark
⭕ o circle
❗ exclamation important warning
❓ question help
⚠️ warning caution alert
🚫 no_entry_sign forbidden prohibited
⛔ no_entry stop
🔴 red_circle
🟠 orange_circle
🟡 yellow_circle
🟢 green_circle
🔵 large_blue_circle
🟣 purple_circle
⚫ black_circle
⚪ white_circle
🔔 bell notification
🔕 no_bell mute
📢 loudspeaker announcement
📣 mega announcement
🏁 checkered_flag finish race
🚩 triangular_flag flag
🏳️ white_flag
🏴 black_flag
➕ heavy_plus_sign add
➖ heavy_minus_sign subtract
➗ heavy_division_sign
✖️ heavy_multiplication_x multiply
♻️ recycle
⬆️ arrow_up
⬇️ arrow_down
⬅️ arrow_left
➡️ arrow_right
🔄 arrows_counterclockwise refresh sync
🔁 repeat loop
🔀 twisted_rightwards_arrows shuffle
▶️ arrow_forward play
⏸️ pause_button
⏹️ stop_button
⏩ fast_forward
💲 heavy_dollar_sign money
💰 moneybag money
💵 dollar money
💳 credit_card payment
🧾 receipt
📦 package box parcel
📫 mailbox
📧 email mail message
📨 incoming_envelope mail
✉️ envelope mail letter
🕐 clock1 time
⏰ alarm_clock time wake
⏳ hourglass_flowing_sand wait time
⌛ hourglass time
🧭 compass direction
🗺️ world_map
🏔️ mountain
🌋 volcano
🏖️ beach
🗿 moyai
🎓 mortar_board graduation education
🎒 school_satchel backpack
👑 crown king queen
💎 gem diamond
💍 ring
👓 eyeglasses
🕶️ dark_sunglasses
👕 shirt tshirt
👖 jeans
👗 dress
👟 athletic_shoe sneaker
🧢 billed_cap hat
🎩 tophat
☂️ umbrella rain
🛡️ shield protection
⚔️ crossed_swords
🏹 bow_and_arrow
🧲 magnet
🔮 crystal_ball
🪄 magic_wand
🧿 nazar_amulet
`;

let cache: Emoji[] | null = null;

/** Every emoji in the list, parsed once. */
export function allEmoji(): Emoji[] {
  cache ??= RAW.split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [char = '', name = '', ...rest] = line.split(/\s+/);
      return { char, name, keywords: rest.join(' ') };
    });
  return cache;
}

/** The emoji whose shortcode or keywords start with (or contain) every word of the query; shortcode matches first. */
export function searchEmoji(query: string): Emoji[] {
  const words = query.trim().toLowerCase().replace(/^:|:$/g, '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return allEmoji();
  const rank = (e: Emoji): number => {
    let score = 0;
    for (const w of words) {
      const name = e.name.toLowerCase();
      const keys = e.keywords.toLowerCase().split(/\s+/);
      if (name === w) score += 0;
      else if (name.startsWith(w)) score += 1;
      else if (keys.some((k) => k === w || k.startsWith(w))) score += 2;
      else if (name.includes(w)) score += 3;
      else return -1;
    }
    return score;
  };
  return allEmoji()
    .map((e) => [e, rank(e)] as const)
    .filter(([, r]) => r >= 0)
    .sort((a, b) => a[1] - b[1])
    .map(([e]) => e);
}
