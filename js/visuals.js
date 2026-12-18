// ====== visuals.js — 飞行物载体渲染入口（本地 Twemoji 素材 + emoji 回退）======
// 设计约束：
//   1. 返回值只是 .flying-item / .static-bubble 内部的普通子元素，不绝对定位、不脱离容器，
//      保证 getBoundingClientRect 仍是命中判定与临近减速的唯一依据。
//   2. 尺寸由 CSS 以 1em 表达，跟随容器的字号（即 --emoji-scale / --bubble-size），
//      不参与飞行动画；动画继续挂在 .flying-item 容器上。
//   3. 素材缺失或加载失败时回退为 emoji 字符，不出现空白或破图。
//
// 素材来源：Twemoji 15.0.0（npm @twemoji/svg），图形 CC BY 4.0。
// 署名与完整许可见 assets/twemoji/LICENSE。
(function () {
    'use strict';

    const TWEMOJI_BASE = 'assets/twemoji/';

    // emoji 字符 → 本地 Twemoji 文件名（仅收录 data.js 与皮肤当前实际用到的字符）
    const TWEMOJI_MAP = {
        "🀄": "1f004.svg",
        "🆕": "1f195.svg",
        "🇨🇳": "1f1e8-1f1f3.svg",
        "🈯": "1f22f.svg",
        "🈶": "1f236.svg",
        "🌀": "1f300.svg",
        "🌃": "1f303.svg",
        "🌅": "1f305.svg",
        "🌆": "1f306.svg",
        "🌇": "1f307.svg",
        "🌈": "1f308.svg",
        "🌉": "1f309.svg",
        "🌊": "1f30a.svg",
        "🌋": "1f30b.svg",
        "🌌": "1f30c.svg",
        "🌍": "1f30d.svg",
        "🌏": "1f30f.svg",
        "🌐": "1f310.svg",
        "🌑": "1f311.svg",
        "🌕": "1f315.svg",
        "🌙": "1f319.svg",
        "🌞": "1f31e.svg",
        "🌟": "1f31f.svg",
        "🌡️": "1f321.svg",
        "🌤️": "1f324.svg",
        "🌦️": "1f326.svg",
        "🌧️": "1f327.svg",
        "🌨️": "1f328.svg",
        "🌫️": "1f32b.svg",
        "🌬️": "1f32c.svg",
        "🌭": "1f32d.svg",
        "🌰": "1f330.svg",
        "🌱": "1f331.svg",
        "🌲": "1f332.svg",
        "🌳": "1f333.svg",
        "🌴": "1f334.svg",
        "🌵": "1f335.svg",
        "🌷": "1f337.svg",
        "🌸": "1f338.svg",
        "🌺": "1f33a.svg",
        "🌻": "1f33b.svg",
        "🌾": "1f33e.svg",
        "🌿": "1f33f.svg",
        "🍂": "1f342.svg",
        "🍃": "1f343.svg",
        "🍅": "1f345.svg",
        "🍇": "1f347.svg",
        "🍉": "1f349.svg",
        "🍊": "1f34a.svg",
        "🍋": "1f34b.svg",
        "🍌": "1f34c.svg",
        "🍍": "1f34d.svg",
        "🍎": "1f34e.svg",
        "🍐": "1f350.svg",
        "🍑": "1f351.svg",
        "🍒": "1f352.svg",
        "🍓": "1f353.svg",
        "🍔": "1f354.svg",
        "🍕": "1f355.svg",
        "🍗": "1f357.svg",
        "🍙": "1f359.svg",
        "🍚": "1f35a.svg",
        "🍜": "1f35c.svg",
        "🍞": "1f35e.svg",
        "🍟": "1f35f.svg",
        "🍡": "1f361.svg",
        "🍣": "1f363.svg",
        "🍤": "1f364.svg",
        "🍦": "1f366.svg",
        "🍩": "1f369.svg",
        "🍪": "1f36a.svg",
        "🍫": "1f36b.svg",
        "🍬": "1f36c.svg",
        "🍭": "1f36d.svg",
        "🍯": "1f36f.svg",
        "🍰": "1f370.svg",
        "🍱": "1f371.svg",
        "🍲": "1f372.svg",
        "🍳": "1f373.svg",
        "🍴": "1f374.svg",
        "🍵": "1f375.svg",
        "🍶": "1f376.svg",
        "🍷": "1f377.svg",
        "🍺": "1f37a.svg",
        "🍽️": "1f37d.svg",
        "🍿": "1f37f.svg",
        "🎀": "1f380.svg",
        "🎁": "1f381.svg",
        "🎂": "1f382.svg",
        "🎃": "1f383.svg",
        "🎆": "1f386.svg",
        "🎇": "1f387.svg",
        "🎈": "1f388.svg",
        "🎉": "1f389.svg",
        "🎊": "1f38a.svg",
        "🎋": "1f38b.svg",
        "🎎": "1f38e.svg",
        "🎒": "1f392.svg",
        "🎓": "1f393.svg",
        "🎖️": "1f396.svg",
        "🎚️": "1f39a.svg",
        "🎛️": "1f39b.svg",
        "🎠": "1f3a0.svg",
        "🎢": "1f3a2.svg",
        "🎣": "1f3a3.svg",
        "🎤": "1f3a4.svg",
        "🎧": "1f3a7.svg",
        "🎨": "1f3a8.svg",
        "🎩": "1f3a9.svg",
        "🎫": "1f3ab.svg",
        "🎬": "1f3ac.svg",
        "🎭": "1f3ad.svg",
        "🎮": "1f3ae.svg",
        "🎯": "1f3af.svg",
        "🎲": "1f3b2.svg",
        "🎵": "1f3b5.svg",
        "🎶": "1f3b6.svg",
        "🎹": "1f3b9.svg",
        "🎻": "1f3bb.svg",
        "🎼": "1f3bc.svg",
        "🎿": "1f3bf.svg",
        "🏀": "1f3c0.svg",
        "🏁": "1f3c1.svg",
        "🏂": "1f3c2.svg",
        "🏃": "1f3c3.svg",
        "🏄": "1f3c4.svg",
        "🏅": "1f3c5.svg",
        "🏆": "1f3c6.svg",
        "🏊": "1f3ca.svg",
        "🏍️": "1f3cd.svg",
        "🏎️": "1f3ce.svg",
        "🏐": "1f3d0.svg",
        "🏓": "1f3d3.svg",
        "🏔️": "1f3d4.svg",
        "🏕️": "1f3d5.svg",
        "🏖️": "1f3d6.svg",
        "🏗️": "1f3d7.svg",
        "🏘️": "1f3d8.svg",
        "🏙️": "1f3d9.svg",
        "🏚️": "1f3da.svg",
        "🏛️": "1f3db.svg",
        "🏜️": "1f3dc.svg",
        "🏝️": "1f3dd.svg",
        "🏞️": "1f3de.svg",
        "🏟️": "1f3df.svg",
        "🏠": "1f3e0.svg",
        "🏡": "1f3e1.svg",
        "🏢": "1f3e2.svg",
        "🏥": "1f3e5.svg",
        "🏦": "1f3e6.svg",
        "🏨": "1f3e8.svg",
        "🏪": "1f3ea.svg",
        "🏫": "1f3eb.svg",
        "🏬": "1f3ec.svg",
        "🏭": "1f3ed.svg",
        "🏮": "1f3ee.svg",
        "🏯": "1f3ef.svg",
        "🏰": "1f3f0.svg",
        "🏷️": "1f3f7.svg",
        "🐀": "1f400.svg",
        "🐂": "1f402.svg",
        "🐄": "1f404.svg",
        "🐉": "1f409.svg",
        "🐊": "1f40a.svg",
        "🐋": "1f40b.svg",
        "🐍": "1f40d.svg",
        "🐎": "1f40e.svg",
        "🐐": "1f410.svg",
        "🐑": "1f411.svg",
        "🐒": "1f412.svg",
        "🐔": "1f414.svg",
        "🐕": "1f415.svg",
        "🐘": "1f418.svg",
        "🐙": "1f419.svg",
        "🐚": "1f41a.svg",
        "🐜": "1f41c.svg",
        "🐝": "1f41d.svg",
        "🐞": "1f41e.svg",
        "🐟": "1f41f.svg",
        "🐠": "1f420.svg",
        "🐢": "1f422.svg",
        "🐣": "1f423.svg",
        "🐤": "1f424.svg",
        "🐦‍⬛": "1f426-200d-2b1b.svg",
        "🐦": "1f426.svg",
        "🐧": "1f427.svg",
        "🐨": "1f428.svg",
        "🐪": "1f42a.svg",
        "🐫": "1f42b.svg",
        "🐬": "1f42c.svg",
        "🐭": "1f42d.svg",
        "🐮": "1f42e.svg",
        "🐯": "1f42f.svg",
        "🐰": "1f430.svg",
        "🐱": "1f431.svg",
        "🐲": "1f432.svg",
        "🐳": "1f433.svg",
        "🐴": "1f434.svg",
        "🐵": "1f435.svg",
        "🐶": "1f436.svg",
        "🐷": "1f437.svg",
        "🐸": "1f438.svg",
        "🐹": "1f439.svg",
        "🐺": "1f43a.svg",
        "🐻‍❄️": "1f43b-200d-2744-fe0f.svg",
        "🐻": "1f43b.svg",
        "🐼": "1f43c.svg",
        "🐾": "1f43e.svg",
        "🐿️": "1f43f.svg",
        "👀": "1f440.svg",
        "👁️": "1f441.svg",
        "👂": "1f442.svg",
        "👃": "1f443.svg",
        "👄": "1f444.svg",
        "👆": "1f446.svg",
        "👈": "1f448.svg",
        "👉": "1f449.svg",
        "👋": "1f44b.svg",
        "👍": "1f44d.svg",
        "👎": "1f44e.svg",
        "👏": "1f44f.svg",
        "👑": "1f451.svg",
        "👔": "1f454.svg",
        "👕": "1f455.svg",
        "👖": "1f456.svg",
        "👗": "1f457.svg",
        "👛": "1f45b.svg",
        "👟": "1f45f.svg",
        "👤": "1f464.svg",
        "👥": "1f465.svg",
        "👦": "1f466.svg",
        "👧": "1f467.svg",
        "👨‍🌾": "1f468-200d-1f33e.svg",
        "👨‍🍳": "1f468-200d-1f373.svg",
        "👨‍🏫": "1f468-200d-1f3eb.svg",
        "👨‍👦": "1f468-200d-1f466.svg",
        "👨‍👩‍👧‍👦": "1f468-200d-1f469-200d-1f467-200d-1f466.svg",
        "👨‍👩‍👧": "1f468-200d-1f469-200d-1f467.svg",
        "👨‍🚒": "1f468-200d-1f692.svg",
        "👨‍⚕️": "1f468-200d-2695-fe0f.svg",
        "👨": "1f468.svg",
        "👩‍🏫": "1f469-200d-1f3eb.svg",
        "👩‍👧": "1f469-200d-1f467.svg",
        "👩‍💼": "1f469-200d-1f4bc.svg",
        "👩‍⚕️": "1f469-200d-2695-fe0f.svg",
        "👩": "1f469.svg",
        "👬": "1f46c.svg",
        "👭": "1f46d.svg",
        "👮": "1f46e.svg",
        "👯": "1f46f.svg",
        "👴": "1f474.svg",
        "👵": "1f475.svg",
        "👶": "1f476.svg",
        "👷": "1f477.svg",
        "👻": "1f47b.svg",
        "👼": "1f47c.svg",
        "👾": "1f47e.svg",
        "💀": "1f480.svg",
        "💃": "1f483.svg",
        "💇": "1f487.svg",
        "💊": "1f48a.svg",
        "💍": "1f48d.svg",
        "💎": "1f48e.svg",
        "💔": "1f494.svg",
        "💕": "1f495.svg",
        "💖": "1f496.svg",
        "💙": "1f499.svg",
        "💝": "1f49d.svg",
        "💡": "1f4a1.svg",
        "💥": "1f4a5.svg",
        "💦": "1f4a6.svg",
        "💧": "1f4a7.svg",
        "💨": "1f4a8.svg",
        "💪": "1f4aa.svg",
        "💫": "1f4ab.svg",
        "💬": "1f4ac.svg",
        "💭": "1f4ad.svg",
        "💯": "1f4af.svg",
        "💰": "1f4b0.svg",
        "💳": "1f4b3.svg",
        "💵": "1f4b5.svg",
        "💹": "1f4b9.svg",
        "💻": "1f4bb.svg",
        "💼": "1f4bc.svg",
        "📄": "1f4c4.svg",
        "📅": "1f4c5.svg",
        "📆": "1f4c6.svg",
        "📈": "1f4c8.svg",
        "📉": "1f4c9.svg",
        "📋": "1f4cb.svg",
        "📌": "1f4cc.svg",
        "📏": "1f4cf.svg",
        "📐": "1f4d0.svg",
        "📑": "1f4d1.svg",
        "📓": "1f4d3.svg",
        "📕": "1f4d5.svg",
        "📖": "1f4d6.svg",
        "📘": "1f4d8.svg",
        "📚": "1f4da.svg",
        "📜": "1f4dc.svg",
        "📝": "1f4dd.svg",
        "📞": "1f4de.svg",
        "📢": "1f4e2.svg",
        "📣": "1f4e3.svg",
        "📥": "1f4e5.svg",
        "📦": "1f4e6.svg",
        "📬": "1f4ec.svg",
        "📮": "1f4ee.svg",
        "📰": "1f4f0.svg",
        "📱": "1f4f1.svg",
        "📷": "1f4f7.svg",
        "📸": "1f4f8.svg",
        "📺": "1f4fa.svg",
        "📻": "1f4fb.svg",
        "🔀": "1f500.svg",
        "🔁": "1f501.svg",
        "🔄": "1f504.svg",
        "🔆": "1f506.svg",
        "🔊": "1f50a.svg",
        "🔋": "1f50b.svg",
        "🔌": "1f50c.svg",
        "🔍": "1f50d.svg",
        "🔑": "1f511.svg",
        "🔒": "1f512.svg",
        "🔓": "1f513.svg",
        "🔔": "1f514.svg",
        "🔖": "1f516.svg",
        "🔗": "1f517.svg",
        "🔝": "1f51d.svg",
        "🔟": "1f51f.svg",
        "🔡": "1f521.svg",
        "🔢": "1f522.svg",
        "🔤": "1f524.svg",
        "🔥": "1f525.svg",
        "🔧": "1f527.svg",
        "🔨": "1f528.svg",
        "🔬": "1f52c.svg",
        "🔭": "1f52d.svg",
        "🔮": "1f52e.svg",
        "🔴": "1f534.svg",
        "🔵": "1f535.svg",
        "🔷": "1f537.svg",
        "🔹": "1f539.svg",
        "🔻": "1f53b.svg",
        "🕊️": "1f54a.svg",
        "🕐": "1f550.svg",
        "🕒": "1f552.svg",
        "🕛": "1f55b.svg",
        "🕯️": "1f56f.svg",
        "🕰️": "1f570.svg",
        "🕶️": "1f576.svg",
        "🕷️": "1f577.svg",
        "🕹️": "1f579.svg",
        "🖊️": "1f58a.svg",
        "🖌️": "1f58c.svg",
        "🖼️": "1f5bc.svg",
        "🗂️": "1f5c2.svg",
        "🗄️": "1f5c4.svg",
        "🗑️": "1f5d1.svg",
        "🗓️": "1f5d3.svg",
        "🗣️": "1f5e3.svg",
        "🗺️": "1f5fa.svg",
        "🗽": "1f5fd.svg",
        "🗿": "1f5ff.svg",
        "😁": "1f601.svg",
        "😄": "1f604.svg",
        "😇": "1f607.svg",
        "😊": "1f60a.svg",
        "😍": "1f60d.svg",
        "😒": "1f612.svg",
        "😔": "1f614.svg",
        "😠": "1f620.svg",
        "😢": "1f622.svg",
        "😤": "1f624.svg",
        "😨": "1f628.svg",
        "😬": "1f62c.svg",
        "😮": "1f62e.svg",
        "😯": "1f62f.svg",
        "😰": "1f630.svg",
        "😱": "1f631.svg",
        "😲": "1f632.svg",
        "😴": "1f634.svg",
        "😵": "1f635.svg",
        "🙂": "1f642.svg",
        "🙇": "1f647.svg",
        "🙋": "1f64b.svg",
        "🙏": "1f64f.svg",
        "🚀": "1f680.svg",
        "🚁": "1f681.svg",
        "🚂": "1f682.svg",
        "🚇": "1f687.svg",
        "🚉": "1f689.svg",
        "🚌": "1f68c.svg",
        "🚏": "1f68f.svg",
        "🚒": "1f692.svg",
        "🚕": "1f695.svg",
        "🚗": "1f697.svg",
        "🚚": "1f69a.svg",
        "🚜": "1f69c.svg",
        "🚢": "1f6a2.svg",
        "🚤": "1f6a4.svg",
        "🚦": "1f6a6.svg",
        "🚧": "1f6a7.svg",
        "🚨": "1f6a8.svg",
        "🚪": "1f6aa.svg",
        "🚫": "1f6ab.svg",
        "🚲": "1f6b2.svg",
        "🚴": "1f6b4.svg",
        "🚶": "1f6b6.svg",
        "🚽": "1f6bd.svg",
        "🚿": "1f6bf.svg",
        "🛃": "1f6c3.svg",
        "🛋️": "1f6cb.svg",
        "🛍️": "1f6cd.svg",
        "🛏️": "1f6cf.svg",
        "🛑": "1f6d1.svg",
        "🛒": "1f6d2.svg",
        "🛕": "1f6d5.svg",
        "🛖": "1f6d6.svg",
        "🛝": "1f6dd.svg",
        "🛞": "1f6de.svg",
        "🛠️": "1f6e0.svg",
        "🛡️": "1f6e1.svg",
        "🛣️": "1f6e3.svg",
        "🛤️": "1f6e4.svg",
        "🛩️": "1f6e9.svg",
        "🛫": "1f6eb.svg",
        "🛰️": "1f6f0.svg",
        "🛳️": "1f6f3.svg",
        "🛸": "1f6f8.svg",
        "🟠": "1f7e0.svg",
        "🟡": "1f7e1.svg",
        "🟢": "1f7e2.svg",
        "🟣": "1f7e3.svg",
        "🟤": "1f7e4.svg",
        "🟦": "1f7e6.svg",
        "🟫": "1f7eb.svg",
        "🟰": "1f7f0.svg",
        "🤒": "1f912.svg",
        "🤔": "1f914.svg",
        "🤕": "1f915.svg",
        "🤖": "1f916.svg",
        "🤗": "1f917.svg",
        "🤜": "1f91c.svg",
        "🤝": "1f91d.svg",
        "🤢": "1f922.svg",
        "🤫": "1f92b.svg",
        "🤲": "1f932.svg",
        "🤸": "1f938.svg",
        "🥁": "1f941.svg",
        "🥃": "1f943.svg",
        "🥇": "1f947.svg",
        "🥈": "1f948.svg",
        "🥊": "1f94a.svg",
        "🥒": "1f952.svg",
        "🥔": "1f954.svg",
        "🥕": "1f955.svg",
        "🥚": "1f95a.svg",
        "🥛": "1f95b.svg",
        "🥞": "1f95e.svg",
        "🥟": "1f95f.svg",
        "🥣": "1f963.svg",
        "🥤": "1f964.svg",
        "🥧": "1f967.svg",
        "🥩": "1f969.svg",
        "🥪": "1f96a.svg",
        "🥬": "1f96c.svg",
        "🥮": "1f96e.svg",
        "🥶": "1f976.svg",
        "🥾": "1f97e.svg",
        "🦀": "1f980.svg",
        "🦁": "1f981.svg",
        "🦂": "1f982.svg",
        "🦃": "1f983.svg",
        "🦅": "1f985.svg",
        "🦆": "1f986.svg",
        "🦇": "1f987.svg",
        "🦈": "1f988.svg",
        "🦉": "1f989.svg",
        "🦊": "1f98a.svg",
        "🦋": "1f98b.svg",
        "🦌": "1f98c.svg",
        "🦍": "1f98d.svg",
        "🦎": "1f98e.svg",
        "🦐": "1f990.svg",
        "🦑": "1f991.svg",
        "🦒": "1f992.svg",
        "🦓": "1f993.svg",
        "🦔": "1f994.svg",
        "🦗": "1f997.svg",
        "🦘": "1f998.svg",
        "🦚": "1f99a.svg",
        "🦜": "1f99c.svg",
        "🦢": "1f9a2.svg",
        "🦦": "1f9a6.svg",
        "🦩": "1f9a9.svg",
        "🦫": "1f9ab.svg",
        "🦭": "1f9ad.svg",
        "🦴": "1f9b4.svg",
        "🦶": "1f9b6.svg",
        "🦷": "1f9b7.svg",
        "🦸": "1f9b8.svg",
        "🧀": "1f9c0.svg",
        "🧁": "1f9c1.svg",
        "🧂": "1f9c2.svg",
        "🧃": "1f9c3.svg",
        "🧈": "1f9c8.svg",
        "🧊": "1f9ca.svg",
        "🧋": "1f9cb.svg",
        "🧍": "1f9cd.svg",
        "🧑‍🎓": "1f9d1-200d-1f393.svg",
        "🧑‍🏫": "1f9d1-200d-1f3eb.svg",
        "🧑‍💼": "1f9d1-200d-1f4bc.svg",
        "🧑‍🚒": "1f9d1-200d-1f692.svg",
        "🧑‍🤝‍🧑": "1f9d1-200d-1f91d-200d-1f9d1.svg",
        "🧑‍✈️": "1f9d1-200d-2708-fe0f.svg",
        "🧑": "1f9d1.svg",
        "🧒": "1f9d2.svg",
        "🧔": "1f9d4.svg",
        "🧗": "1f9d7.svg",
        "🧘": "1f9d8.svg",
        "🧙": "1f9d9.svg",
        "🧚‍♀️": "1f9da-200d-2640-fe0f.svg",
        "🧚": "1f9da.svg",
        "🧠": "1f9e0.svg",
        "🧢": "1f9e2.svg",
        "🧣": "1f9e3.svg",
        "🧥": "1f9e5.svg",
        "🧧": "1f9e7.svg",
        "🧩": "1f9e9.svg",
        "🧪": "1f9ea.svg",
        "🧭": "1f9ed.svg",
        "🧮": "1f9ee.svg",
        "🧰": "1f9f0.svg",
        "🧱": "1f9f1.svg",
        "🧳": "1f9f3.svg",
        "🧴": "1f9f4.svg",
        "🧵": "1f9f5.svg",
        "🧸": "1f9f8.svg",
        "🧹": "1f9f9.svg",
        "🧺": "1f9fa.svg",
        "🧼": "1f9fc.svg",
        "🧽": "1f9fd.svg",
        "🧾": "1f9fe.svg",
        "🪁": "1fa81.svg",
        "🪄": "1fa84.svg",
        "🪐": "1fa90.svg",
        "🪑": "1fa91.svg",
        "🪖": "1fa96.svg",
        "🪙": "1fa99.svg",
        "🪜": "1fa9c.svg",
        "🪟": "1fa9f.svg",
        "🪥": "1faa5.svg",
        "🪨": "1faa8.svg",
        "🪰": "1fab0.svg",
        "🪴": "1fab4.svg",
        "🪵": "1fab5.svg",
        "🪶": "1fab6.svg",
        "🪷": "1fab7.svg",
        "🪼": "1fabc.svg",
        "🫐": "1fad0.svg",
        "🫘": "1fad8.svg",
        "🫧": "1fae7.svg",
        "↔️": "2194.svg",
        "⌨️": "2328.svg",
        "⏩": "23e9.svg",
        "⏭️": "23ed.svg",
        "⏮️": "23ee.svg",
        "⏰": "23f0.svg",
        "⏱️": "23f1.svg",
        "⏳": "23f3.svg",
        "⏸️": "23f8.svg",
        "⏹️": "23f9.svg",
        "⏺️": "23fa.svg",
        "☀️": "2600.svg",
        "☁️": "2601.svg",
        "☂️": "2602.svg",
        "☄️": "2604.svg",
        "☕": "2615.svg",
        "♂": "2642.svg",
        "♟️": "265f.svg",
        "♨️": "2668.svg",
        "♻️": "267b.svg",
        "♾️": "267e.svg",
        "⚓": "2693.svg",
        "⚔️": "2694.svg",
        "⚖️": "2696.svg",
        "⚙️": "2699.svg",
        "⚛️": "269b.svg",
        "⚠️": "26a0.svg",
        "⚡": "26a1.svg",
        "⚪": "26aa.svg",
        "⚫": "26ab.svg",
        "⚽": "26bd.svg",
        "⚾": "26be.svg",
        "⛄": "26c4.svg",
        "⛈️": "26c8.svg",
        "⛰️": "26f0.svg",
        "⛲": "26f2.svg",
        "⛴️": "26f4.svg",
        "⛵": "26f5.svg",
        "⛸️": "26f8.svg",
        "⛽": "26fd.svg",
        "✂️": "2702.svg",
        "✅": "2705.svg",
        "✈️": "2708.svg",
        "✉️": "2709.svg",
        "✊": "270a.svg",
        "✋": "270b.svg",
        "✍️": "270d.svg",
        "✏️": "270f.svg",
        "✔️": "2714.svg",
        "✖️": "2716.svg",
        "✨": "2728.svg",
        "❄️": "2744.svg",
        "❌": "274c.svg",
        "❓": "2753.svg",
        "❗": "2757.svg",
        "❤️": "2764.svg",
        "➕": "2795.svg",
        "➖": "2796.svg",
        "➗": "2797.svg",
        "➡️": "27a1.svg",
        "⬅️": "2b05.svg",
        "⬆️": "2b06.svg",
        "⬇️": "2b07.svg",
        "⭐": "2b50.svg",
        "⭕": "2b55.svg",
        "0️⃣": "30-20e3.svg",
        "1️⃣": "31-20e3.svg",
        "2️⃣": "32-20e3.svg",
        "3️⃣": "33-20e3.svg",
        "4️⃣": "34-20e3.svg",
        "5️⃣": "35-20e3.svg",
        "6️⃣": "36-20e3.svg",
        "7️⃣": "37-20e3.svg",
        "8️⃣": "38-20e3.svg",
        "9️⃣": "39-20e3.svg"
    };

    // 去掉变体选择符后再查一次，兼容未来数据里出现不带 FE0F 的等价写法
    const TWEMOJI_MAP_PLAIN = {};
    Object.keys(TWEMOJI_MAP).forEach(function (key) {
        const plain = key.replace(/\uFE0F/g, '');
        if (!TWEMOJI_MAP_PLAIN[plain]) TWEMOJI_MAP_PLAIN[plain] = TWEMOJI_MAP[key];
    });

    function resolveAsset(emoji) {
        if (!emoji) return '';
        const key = String(emoji);
        return TWEMOJI_MAP[key] || TWEMOJI_MAP_PLAIN[key.replace(/\uFE0F/g, '')] || '';
    }

    // 数据里没有配图的词条（部分汉字/词语的 emoji 是空字符串）用这组图标兜底。
    // 优先使用调用方传入的皮肤图标池（skin.flying），没有时退回学习主题图标。
    const DEFAULT_CARRIER_EMOJIS = ['📖', '✏️', '💡', '🌟', '📚'];
    let _fallbackEmojiIdx = 0;

    function pickFallbackEmoji(pool) {
        let list = [];
        if (Array.isArray(pool)) {
            for (let i = 0; i < pool.length; i++) {
                if (pool[i]) list.push(pool[i]);
            }
        }
        if (!list.length) list = DEFAULT_CARRIER_EMOJIS;
        // 轮转而不是纯随机：同一批泡泡默认图标分布均匀，也不会连续重复
        const picked = list[_fallbackEmojiIdx % list.length];
        _fallbackEmojiIdx++;
        return picked;
    }

    App.register('visuals', function (exports) {
        /** 最小转义 — 内容来自本地数据，仍避免拼出破损标记 */
        function escapeText(value) {
            return String(value == null ? '' : value)
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
        }

        /** 查询某字符对应的本地素材文件；无素材返回空字符串 */
        exports.getCarrierAsset = resolveAsset;

        /** 映射表条目数（供自检/验证脚本使用） */
        exports.assetCount = Object.keys(TWEMOJI_MAP).length;

        /**
         * 解析词条在泡泡上使用的图标。
         * 有 emoji 直接用；emoji 为空或缺失时回退到皮肤图标池 / 通用默认图标，
         * 避免部分汉字、词语等题目只剩文字、没有泡泡图标。
         * @param {{emoji?: string}} item
         * @param {string[]} [fallbackPool] 默认图标池（通常传当前皮肤的 flying）
         * @returns {string}
         */
        exports.resolveCarrierEmoji = function (item, fallbackPool) {
            if (!item) return '';
            if (item.emoji) return item.emoji;
            return pickFallbackEmoji(fallbackPool);
        };

        /**
         * 单行文字「测量后定字号」：把文字宽度压进可用宽度，结果写入 CSS 变量。
         *
         * 选「渲染后测量」而不是 canvas.measureText：
         * 1. 正文字体是自托管 Andika + font-display: swap，canvas 需要自己维护
         *    font 简写字符串，字体回退/字重/字距一旦变化就会与真实排版漂移；
         * 2. 直接读 scrollWidth 用的是浏览器最终排版结果，天然覆盖 nowrap 换行、
         *    字重、字体回退等所有因素，也不需要处理字体加载时序（静态布局已有
         *    fonts.ready 后的幂等重排）。
         * 代价是每次调用触发一次强制布局；单批泡泡 ≤12 个，档位/收缩迭代若干轮，成本可接受。
         *
         * 前置条件：元素必须已经是 white-space: nowrap，scrollWidth 才等于单行宽度。
         *
         * @param {HTMLElement} el 需要测量的元素（文字容器）
         * @param {number} [availWidth] 可用宽度；省略或 ≤0 时取 el.clientWidth
         * @param {{floor?:number, property?:string, target?:HTMLElement}} [options]
         *        floor 缩放下限（默认 0.5）；property 写入的 CSS 变量名（默认 --fit-scale）；
         *        target 变量写入的目标元素（默认 el，需要让兄弟节点共享时传父容器）
         * @returns {number} 实际应用的缩放（floor–1）
         */
        exports.fitTextToWidth = function (el, availWidth, options) {
            if (!el) return 1;
            const opts = options || {};
            const floor = Number.isFinite(opts.floor) ? Math.max(0.1, opts.floor) : 0.5;
            const prop = opts.property || '--fit-scale';
            const target = opts.target || el;
            const wrapClass = opts.wrapClass || 'fit-wrap-on-overflow';

            // 复位到 1 再测，保证拿到的是未缩放的单行原始宽度
            if (opts.wrapOnOverflow && target.classList) target.classList.remove(wrapClass);
            target.style.setProperty(prop, '1');
            const natural = el.scrollWidth || 0;
            const avail = Number(availWidth) > 0 ? Number(availWidth) : el.clientWidth;
            if (!natural || !avail) return 1;

            // 已经装得下（含 scrollWidth 取整误差）就保持 1，避免无谓缩小
            if (natural <= avail + 0.5) {
                target.style.setProperty(prop, '1');
                return 1;
            }

            // 儿童可读性：允许在框内换行，而不是先把字压到过小。
            if (opts.wrapOnOverflow) {
                if (target.classList) target.classList.add(wrapClass);
                target.style.setProperty(prop, '1');
                return 1;
            }

            // 需要收缩：留 0.5px 舍入余量，避免取整后仍差一点点导致溢出
            const scale = Math.max(floor, Math.min(1, (avail - 0.5) / natural));
            target.style.setProperty(prop, scale.toFixed(3));
            return scale;
        };

        /**
         * 渲染飞行物载体
         * @param {string} emoji 载体字符（空字符串表示该题不配图，由调用方走纯文字卡片）
         * @returns {string} 可直接写入 innerHTML 的 HTML 字符串；空字符串表示无载体
         */
        exports.renderCarrier = function (emoji) {
            if (!emoji) return '';
            const glyph = escapeText(emoji);
            const file = resolveAsset(emoji);
            let art;
            if (file) {
                art = '<img class="carrier-img" src="' + TWEMOJI_BASE + file + '" alt=""'
                    + ' draggable="false">'
                    + '<span class="carrier-emoji">' + glyph + '</span>';
            } else {
                art = '<span class="carrier-emoji">' + glyph + '</span>';
            }
            // 图像本身就是载体；不额外套圆圈 / 高光，避免遮挡或干扰识图。
            return '<span class="carrier-stack' + (file ? ' carrier-stack--art' : '') + '">'
                + art
                + '</span>';
        };

        // 素材加载失败：隐藏破图，露出字符兜底。
        // img 的 error 事件不冒泡，故在捕获阶段监听；只处理载体图片。
        if (typeof document !== 'undefined' && !document.__ftCarrierErrorBound) {
            document.__ftCarrierErrorBound = true;
            document.addEventListener('error', function (event) {
                const target = event.target;
                if (!target || !target.classList || !target.classList.contains('carrier-img')) return;
                target.style.display = 'none';
                const stack = target.parentNode;
                if (stack && stack.classList) stack.classList.add('carrier-art-failed');
            }, true);
        }

        // 兼容旧全局调用
        window.renderCarrier = exports.renderCarrier;
    });
})();
