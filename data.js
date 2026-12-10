// ====== 学习数据 ======

// 英语 - 字母
const englishAlphabet = {
    id: 'en-alphabet',
    name: '学字母',
    icon: '🔤',
    type: 'single',
    emoji: '✈️',
    items: [
        { text: 'A', word: 'Apple', emoji: '🍎' },
        { text: 'B', word: 'Bear', emoji: '🐻' },
        { text: 'C', word: 'Cat', emoji: '🐱' },
        { text: 'D', word: 'Dog', emoji: '🐶' },
        { text: 'E', word: 'Elephant', emoji: '🐘' },
        { text: 'F', word: 'Fish', emoji: '🐟' },
        { text: 'G', word: 'Giraffe', emoji: '🦒' },
        { text: 'H', word: 'House', emoji: '🏠' },
        { text: 'I', word: 'Ice cream', emoji: '🍦' },
        { text: 'J', word: 'Juice', emoji: '🧃' },
        { text: 'K', word: 'Kite', emoji: '🪁' },
        { text: 'L', word: 'Lion', emoji: '🦁' },
        { text: 'M', word: 'Monkey', emoji: '🐒' },
        { text: 'N', word: 'Nest', emoji: '🐣' },
        { text: 'O', word: 'Orange', emoji: '🍊' },
        { text: 'P', word: 'Panda', emoji: '🐼' },
        { text: 'Q', word: 'Queen', emoji: '👑' },
        { text: 'R', word: 'Rabbit', emoji: '🐰' },
        { text: 'S', word: 'Sun', emoji: '☀️' },
        { text: 'T', word: 'Tiger', emoji: '🐯' },
        { text: 'U', word: 'Umbrella', emoji: '☂️' },
        { text: 'V', word: 'Violin', emoji: '🎻' },
        { text: 'W', word: 'Water', emoji: '💧' },
        { text: 'X', word: 'Xylophone', emoji: '' },
        { text: 'Y', word: 'Yogurt', emoji: '🥛' },
        { text: 'Z', word: 'Zoo', emoji: '🐾' }
    ]
};

// 英语 - 单词（简单动物/水果/颜色）
const englishWords = {
    id: 'en-words',
    name: '学单词',
    icon: '📝',
    type: 'word',
    emoji: '🚀',
    items: [
        // 动物 Animals (8)
        { text: 'cat', zh: '猫', emoji: '🐱' },
        { text: 'dog', zh: '狗', emoji: '🐶' },
        { text: 'bird', zh: '鸟', emoji: '🐦' },
        { text: 'fish', zh: '鱼', emoji: '🐟' },
        { text: 'pig', zh: '猪', emoji: '🐷' },
        { text: 'cow', zh: '牛', emoji: '🐮' },
        { text: 'duck', zh: '鸭子', emoji: '🦆' },
        { text: 'frog', zh: '青蛙', emoji: '🐸' },
        // 水果 Fruits (7)
        { text: 'apple', zh: '苹果', emoji: '🍎' },
        { text: 'banana', zh: '香蕉', emoji: '🍌' },
        { text: 'grape', zh: '葡萄', emoji: '🍇' },
        { text: 'pear', zh: '梨', emoji: '🍐' },
        { text: 'peach', zh: '桃子', emoji: '🍑' },
        { text: 'lemon', zh: '柠檬', emoji: '🍋' },
        { text: 'orange', zh: '橙子', emoji: '🍊' },
        // 颜色 Colors (7)
        { text: 'red', zh: '红色', emoji: '🔴' },
        { text: 'blue', zh: '蓝色', emoji: '🔵' },
        { text: 'green', zh: '绿色', emoji: '🟢' },
        { text: 'yellow', zh: '黄色', emoji: '🟡' },
        { text: 'pink', zh: '粉色', emoji: '🌸' },
        { text: 'black', zh: '黑色', emoji: '⚫' },
        { text: 'white', zh: '白色', emoji: '⚪' },
        // 玩具/学习 (6)
        { text: 'ball', zh: '球', emoji: '⚽' },
        { text: 'doll', zh: '娃娃', emoji: '🎎' },
        { text: 'book', zh: '书', emoji: '📚' },
        { text: 'pen', zh: '笔', emoji: '🖊️' },
        { text: 'bag', zh: '书包', emoji: '🎒' },
        { text: 'toy', zh: '玩具', emoji: '🧸' },
        // 身体 Body (6)
        { text: 'eye', zh: '眼睛', emoji: '👁️' },
        { text: 'ear', zh: '耳朵', emoji: '👂' },
        { text: 'nose', zh: '鼻子', emoji: '👃' },
        { text: 'hand', zh: '手', emoji: '✋' },
        { text: 'foot', zh: '脚', emoji: '🦶' },
        { text: 'mouth', zh: '嘴巴', emoji: '👄' },
        // 家庭 Family (5)
        { text: 'dad', zh: '爸爸', emoji: '👨' },
        { text: 'mom', zh: '妈妈', emoji: '👩' },
        { text: 'baby', zh: '宝宝', emoji: '👶' },
        { text: 'grandpa', zh: '爷爷', emoji: '👴' },
        { text: 'grandma', zh: '奶奶', emoji: '👵' },
        // 食物 Food (4)
        { text: 'rice', zh: '米饭', emoji: '🍚' },
        { text: 'bread', zh: '面包', emoji: '🍞' },
        { text: 'milk', zh: '牛奶', emoji: '🥛' },
        { text: 'egg', zh: '鸡蛋', emoji: '🥚' },
        // 数字 Numbers (3)
        { text: 'one', zh: '一', emoji: '1️⃣' },
        { text: 'two', zh: '二', emoji: '2️⃣' },
        { text: 'three', zh: '三', emoji: '3️⃣' },
        // ===== v2.0：常用词汇扩展 V1 — 动物 Animals (25)
        { text: 'horse', zh: '马', emoji: '🐴' },
        { text: 'sheep', zh: '羊', emoji: '🐑' },
        { text: 'goat', zh: '山羊', emoji: '🐐' },
        { text: 'rabbit', zh: '兔子', emoji: '🐰' },
        { text: 'mouse', zh: '老鼠', emoji: '🐭' },
        { text: 'rat', zh: '大鼠', emoji: '🐀' },
        { text: 'lion', zh: '狮子', emoji: '🦁' },
        { text: 'tiger', zh: '老虎', emoji: '🐯' },
        { text: 'bear', zh: '熊', emoji: '🐻' },
        { text: 'monkey', zh: '猴子', emoji: '🐵' },
        { text: 'snake', zh: '蛇', emoji: '🐍' },
        { text: 'turtle', zh: '乌龟', emoji: '🐢' },
        { text: 'eagle', zh: '鹰', emoji: '🦅' },
        { text: 'whale', zh: '鲸鱼', emoji: '🐋' },
        { text: 'shark', zh: '鲨鱼', emoji: '🦈' },
        { text: 'zebra', zh: '斑马', emoji: '🦓' },
        { text: 'giraffe', zh: '长颈鹿', emoji: '🦒' },
        { text: 'panda', zh: '熊猫', emoji: '🐼' },
        { text: 'koala', zh: '考拉', emoji: '🐨' },
        { text: 'fox', zh: '狐狸', emoji: '🦊' },
        { text: 'wolf', zh: '狼', emoji: '🐺' },
        { text: 'deer', zh: '鹿', emoji: '🦌' },
        { text: 'owl', zh: '猫头鹰', emoji: '🦉' },
        { text: 'crow', zh: '乌鸦', emoji: '🐦‍⬛' },
        // ===== v2.0：常用词汇扩展 V1 — 家庭 Family (20)
        { text: 'sister', zh: '妹妹', emoji: '👧' },
        { text: 'brother', zh: '弟弟', emoji: '👦' },
        { text: 'uncle', zh: '叔叔', emoji: '👨‍👦' },
        { text: 'aunt', zh: '阿姨', emoji: '👩‍👧' },
        { text: 'cousin', zh: '表哥/表姐', emoji: '👦' },
        { text: 'friend', zh: '朋友', emoji: '🤝' },
        { text: 'teacher', zh: '老师', emoji: '👩‍🏫' },
        { text: 'doctor', zh: '医生', emoji: '👨‍⚕️' },
        { text: 'police', zh: '警察', emoji: '👮' },
        { text: 'fireman', zh: '消防员', emoji: '👨‍🚒' },
        { text: 'driver', zh: '司机', emoji: '🚗' },
        { text: 'farmer', zh: '农民', emoji: '👨‍🌾' },
        { text: 'artist', zh: '艺术家', emoji: '🎨' },
        { text: 'singer', zh: '歌手', emoji: '🎤' },
        { text: 'dancer', zh: '舞者', emoji: '💃' },
        { text: 'player', zh: '玩家', emoji: '🎮' },
        { text: 'hero', zh: '英雄', emoji: '🦸' },
        { text: 'angel', zh: '天使', emoji: '👼' },
        { text: 'monster', zh: '怪物', emoji: '👾' },
        // ===== v2.0：常用词汇扩展 V1 — 食物 Food (25)
        { text: 'pizza', zh: '披萨', emoji: '🍕' },
        { text: 'burger', zh: '汉堡', emoji: '🍔' },
        { text: 'sandwich', zh: '三明治', emoji: '🥪' },
        { text: 'soup', zh: '汤', emoji: '🍲' },
        { text: 'bread', zh: '面包', emoji: '🍞' },
        { text: 'rice', zh: '米饭', emoji: '🍚' },
        { text: 'noodle', zh: '面条', emoji: '🍜' },
        { text: 'egg', zh: '鸡蛋', emoji: '🥚' },
        { text: 'cheese', zh: '奶酪', emoji: '🧀' },
        { text: 'butter', zh: '黄油', emoji: '🧈' },
        { text: 'sugar', zh: '糖', emoji: '🍬' },
        { text: 'coffee', zh: '咖啡', emoji: '☕' },
        { text: 'tea', zh: '茶', emoji: '🍵' },
        { text: 'water', zh: '水', emoji: '💧' },
        { text: 'juice', zh: '果汁', emoji: '🧃' },
        { text: 'milk', zh: '牛奶', emoji: '🥛' },
        { text: 'icecream', zh: '冰淇淋', emoji: '🍦' },
        { text: 'candy', zh: '糖果', emoji: '🍬' },
        { text: 'cake', zh: '蛋糕', emoji: '🍰' },
        { text: 'cookie', zh: '饼干', emoji: '🍪' },
        { text: 'apple', zh: '苹果', emoji: '🍎' },
        // ===== v2.0：常用词汇扩展 V1 — 动作 Verbs (25)
        { text: 'run', zh: '跑', emoji: '🏃' },
        { text: 'jump', zh: '跳', emoji: '🤸' },
        { text: 'swim', zh: '游泳', emoji: '🏊' },
        { text: 'fly', zh: '飞', emoji: '✈️' },
        { text: 'sing', zh: '唱歌', emoji: '🎤' },
        { text: 'dance', zh: '跳舞', emoji: '💃' },
        { text: 'draw', zh: '画', emoji: '🎨' },
        { text: 'write', zh: '写', emoji: '✍️' },
        { text: 'read', zh: '读', emoji: '📖' },
        { text: 'count', zh: '数', emoji: '🔢' },
        { text: 'find', zh: '找', emoji: '🔍' },
        { text: 'help', zh: '帮助', emoji: '🤝' },
        { text: 'play', zh: '玩', emoji: '🎮' },
        { text: 'walk', zh: '走', emoji: '🚶' },
        { text: 'climb', zh: '爬', emoji: '🧗' },
        { text: 'throw', zh: '扔', emoji: '🎯' },
        { text: 'catch', zh: '接', emoji: '🤝' },
        { text: 'push', zh: '推', emoji: '💪' },
        { text: 'pull', zh: '拉', emoji: '🤲' },
        { text: 'open', zh: '开', emoji: '🔓' },
        { text: 'close', zh: '关', emoji: '🔒' },
        { text: 'start', zh: '开始', emoji: '🚀' },
        { text: 'stop', zh: '停止', emoji: '⏹️' },
        // ===== v2.0：常用词汇扩展 V1 — 形容 Adjectives (20)
        { text: 'big', zh: '大', emoji: '🐘' },
        { text: 'small', zh: '小', emoji: '🐜' },
        { text: 'happy', zh: '开心', emoji: '😄' },
        { text: 'sad', zh: '难过', emoji: '😢' },
        { text: 'fast', zh: '快', emoji: '⚡' },
        { text: 'slow', zh: '慢', emoji: '🐢' },
        { text: 'hot', zh: '热', emoji: '🔥' },
        { text: 'cold', zh: '冷', emoji: '❄️' },
        { text: 'good', zh: '好', emoji: '👍' },
        { text: 'bad', zh: '坏', emoji: '👎' },
        { text: 'new', zh: '新', emoji: '✨' },
        { text: 'old', zh: '旧', emoji: '🏚️' },
        { text: 'young', zh: '小', emoji: '🧒' },
        { text: 'long', zh: '长', emoji: '📏' },
        { text: 'short', zh: '短', emoji: '📏' },
        { text: 'high', zh: '高', emoji: '⬆️' },
        { text: 'low', zh: '低', emoji: '⬇️' },
        { text: 'early', zh: '早', emoji: '🌅' },
        { text: 'late', zh: '晚', emoji: '🌆' },
        { text: 'right', zh: '右', emoji: '👉' },
        { text: 'left', zh: '左', emoji: '👈' }
    ]
};

// 英语 - 日常口语句（静态拖拽排序：按单词拆分）
const englishSentences = {
    id: 'en-sentences',
    name: '日常口语',
    icon: '💬',
    type: 'sentence',
    playMode: 'static-order',
    emoji: '💬',
    items: [
        { text: 'Good morning', zh: '早上好', emoji: '🌅' },
        { text: 'I am happy', zh: '我很开心', emoji: '😄' },
        { text: 'How are you', zh: '你好吗', emoji: '🙋' },
        { text: 'Thank you', zh: '谢谢你', emoji: '🙏' },
        { text: 'See you later', zh: '回头见', emoji: '👋' },
        { text: 'I love you', zh: '我爱你', emoji: '❤️' },
        { text: 'Good night', zh: '晚安', emoji: '🌙' },
        { text: 'Nice to meet you', zh: '很高兴认识你', emoji: '🤝' },
        { text: 'Let us play', zh: '我们一起玩', emoji: '⚽' },
        { text: 'I am hungry', zh: '我饿了', emoji: '🍎' }
    ]
};

// 英语 - 对话（file:// 兜底种子；正常部署以 data/en/dialogues_L*.json 为准）
const englishDialogues = {
    id: 'en-dialogues',
    name: '对话',
    icon: '🗣️',
    type: 'dialogue',
    playMode: 'dialogue',
    emoji: '💬',
    items: [
        { id: 'd01-01', text: '初次见面', scene: '初次见面', emoji: '🤝', level: 1,
          turns: [
              { speaker: 'A', text: 'Hello!', zh: '你好！' },
              { speaker: 'B', text: 'Hi!', zh: '嗨！' }
          ] },
        { id: 'd01-02', text: '询问名字', scene: '询问名字', emoji: '🙋', level: 1,
          turns: [
              { speaker: 'A', text: "What's your name?", zh: '你叫什么名字？' },
              { speaker: 'B', text: 'My name is Tom.', zh: '我叫汤姆。' }
          ] },
        { id: 'd01-03', text: '见面问候', scene: '见面问候', emoji: '😊', level: 1,
          turns: [
              { speaker: 'A', text: 'How are you?', zh: '你好吗？' },
              { speaker: 'B', text: "I'm fine, thank you.", zh: '我很好，谢谢你。' }
          ] },
        { id: 'd01-04', text: '介绍朋友', scene: '介绍朋友', emoji: '👧', level: 1,
          turns: [
              { speaker: 'A', text: 'This is my friend, Lucy.', zh: '这是我的朋友露西。' },
              { speaker: 'B', text: 'Nice to meet you.', zh: '很高兴认识你。' }
          ] },
        { id: 'd01-05', text: '一起玩', scene: '一起玩', emoji: '⚽', level: 1,
          turns: [
              { speaker: 'A', text: 'Can I play with you?', zh: '我可以和你一起玩吗？' },
              { speaker: 'B', text: "Sure! Let's go.", zh: '当然！走吧。' }
          ] },
        { id: 'd01-06', text: '表示感谢', scene: '表示感谢', emoji: '🙏', level: 1,
          turns: [
              { speaker: 'A', text: 'Thank you very much.', zh: '非常感谢你。' },
              { speaker: 'B', text: "You're welcome.", zh: '不客气。' }
          ] },
        { id: 'd01-07', text: '询问年龄', scene: '询问年龄', emoji: '🎂', level: 1,
          turns: [
              { speaker: 'A', text: 'How old are you?', zh: '你几岁了？' },
              { speaker: 'B', text: "I'm five.", zh: '我五岁。' }
          ] },
        { id: 'd01-08', text: '放学道别', scene: '放学道别', emoji: '👋', level: 1,
          turns: [
              { speaker: 'A', text: 'Goodbye!', zh: '再见！' },
              { speaker: 'B', text: 'See you tomorrow!', zh: '明天见！' }
          ] }
    ]
};


// 英语 - 数字 / 星期 / 月份（常用词）
const englishCommon = {
    id: 'en-common',
    name: '数字·星期·月份',
    icon: '🔢',
    type: 'word',
    emoji: '📅',
    hiddenInMenu: true,
    items: [
        { text: 'zero', zh: '零', emoji: '0️⃣' },
        { text: 'one', zh: '一', emoji: '1️⃣' },
        { text: 'two', zh: '二', emoji: '2️⃣' },
        { text: 'three', zh: '三', emoji: '3️⃣' },
        { text: 'four', zh: '四', emoji: '4️⃣' },
        { text: 'five', zh: '五', emoji: '5️⃣' },
        { text: 'six', zh: '六', emoji: '6️⃣' },
        { text: 'seven', zh: '七', emoji: '7️⃣' },
        { text: 'eight', zh: '八', emoji: '8️⃣' },
        { text: 'nine', zh: '九', emoji: '9️⃣' },
        { text: 'ten', zh: '十', emoji: '🔟' },
        { text: 'eleven', zh: '十一', emoji: '🔢' },
        { text: 'twelve', zh: '十二', emoji: '🕛' },
        { text: 'Monday', zh: '星期一', emoji: '📅' },
        { text: 'Tuesday', zh: '星期二', emoji: '📅' },
        { text: 'Wednesday', zh: '星期三', emoji: '📅' },
        { text: 'Thursday', zh: '星期四', emoji: '📅' },
        { text: 'Friday', zh: '星期五', emoji: '📅' },
        { text: 'Saturday', zh: '星期六', emoji: '📅' },
        { text: 'Sunday', zh: '星期日', emoji: '📅' },
        { text: 'January', zh: '一月', emoji: '🗓️' },
        { text: 'February', zh: '二月', emoji: '🗓️' },
        { text: 'March', zh: '三月', emoji: '🗓️' },
        { text: 'April', zh: '四月', emoji: '🗓️' },
        { text: 'May', zh: '五月', emoji: '🗓️' },
        { text: 'June', zh: '六月', emoji: '🗓️' },
        { text: 'July', zh: '七月', emoji: '🗓️' },
        { text: 'August', zh: '八月', emoji: '🗓️' },
        { text: 'September', zh: '九月', emoji: '🗓️' },
        { text: 'October', zh: '十月', emoji: '🗓️' },
        { text: 'November', zh: '十一月', emoji: '🗓️' },
        { text: 'December', zh: '十二月', emoji: '🗓️' },
        { text: 'day', zh: '天', emoji: '📆' },
        { text: 'week', zh: '星期', emoji: '📅' },
        { text: 'month', zh: '月', emoji: '🗓️' },
        { text: 'year', zh: '年', emoji: '🎊' }
    ]
};

// 中文 - 拼音
const chinesePinyin = {
    id: 'zh-pinyin',
    name: '学拼音',
    icon: '🔡',
    type: 'single',
    emoji: '🚂',
    items: [
        { text: 'a', word: '啊', emoji: '😮' },
        { text: 'o', word: '哦', emoji: '😯' },
        { text: 'e', word: '鹅', emoji: '🦢' },
        { text: 'i', word: '衣', emoji: '👕' },
        { text: 'u', word: '乌', emoji: '🦅' },
        { text: 'ü', word: '鱼', emoji: '🐟' },
        { text: 'b', word: '播', emoji: '📻' },
        { text: 'p', word: '坡', emoji: '⛰️' },
        { text: 'm', word: '摸', emoji: '👋' },
        { text: 'f', word: '佛', emoji: '🙏' },
        { text: 'd', word: '得', emoji: '👍' },
        { text: 't', word: '特', emoji: '✋' },
        { text: 'n', word: '呢', emoji: '🤔' },
        { text: 'l', word: '了', emoji: '📏' },
        { text: 'g', word: '哥', emoji: '👦' },
        { text: 'k', word: '可', emoji: '🤗' },
        { text: 'h', word: '喝', emoji: '🥤' },
        { text: 'j', word: '鸡', emoji: '🐔' },
        { text: 'q', word: '气', emoji: '💨' },
        { text: 'x', word: '西', emoji: '🍉' },
        { text: 'zh', word: '知', emoji: '🐷' },
        { text: 'ch', word: '吃', emoji: '🍽️' },
        { text: 'sh', word: '诗', emoji: '📜' },
        { text: 'r', word: '日', emoji: '☀️' },
        { text: 'z', word: '资', emoji: '💰' },
        { text: 'c', word: '次', emoji: '✨' },
        { text: 's', word: '思', emoji: '💭' }
    ]
};

// 中文 - 数字（阿拉伯数字 0–9；word 为中文读法，供朗读）
const chineseNumbers = {
    id: 'zh-numbers',
    name: '学数字',
    icon: '🐼',
    type: 'single',
    emoji: '🎲',
    items: [
        { text: '0', word: '零', pinyin: 'líng', meaning: 'zero', emoji: '🐰' },
        { text: '1', word: '一', pinyin: 'yī', meaning: 'one', emoji: '🐱' },
        { text: '2', word: '二', pinyin: 'èr', meaning: 'two', emoji: '🐶' },
        { text: '3', word: '三', pinyin: 'sān', meaning: 'three', emoji: '🐼' },
        { text: '4', word: '四', pinyin: 'sì', meaning: 'four', emoji: '🐨' },
        { text: '5', word: '五', pinyin: 'wǔ', meaning: 'five', emoji: '🦊' },
        { text: '6', word: '六', pinyin: 'liù', meaning: 'six', emoji: '🐯' },
        { text: '7', word: '七', pinyin: 'qī', meaning: 'seven', emoji: '🦁' },
        { text: '8', word: '八', pinyin: 'bā', meaning: 'eight', emoji: '🐷' },
        { text: '9', word: '九', pinyin: 'jiǔ', meaning: 'nine', emoji: '🐸' }
    ]
};

// 中文 - 汉字（简单常用字）
const chineseChars = {
    id: 'zh-chars',
    name: '学汉字',
    icon: '🀄',
    type: 'single',
    emoji: '⛵',
    items: [
        { text: '人', trad: '人', pinyin: 'rén', meaning: 'people', emoji: '👤' },
        { text: '口', trad: '口', pinyin: 'kǒu', meaning: 'mouth', emoji: '👄' },
        { text: '日', trad: '日', pinyin: 'rì', meaning: 'sun/day', emoji: '☀️' },
        { text: '月', trad: '月', pinyin: 'yuè', meaning: 'moon/month', emoji: '🌙' },
        { text: '水', trad: '水', pinyin: 'shuǐ', meaning: 'water', emoji: '💧' },
        { text: '火', trad: '火', pinyin: 'huǒ', meaning: 'fire', emoji: '🔥' },
        { text: '山', trad: '山', pinyin: 'shān', meaning: 'mountain', emoji: '⛰️' },
        { text: '木', trad: '木', pinyin: 'mù', meaning: 'tree/wood', emoji: '🌲' },
        { text: '土', trad: '土', pinyin: 'tǔ', meaning: 'soil/earth', emoji: '🟫' },
        { text: '天', trad: '天', pinyin: 'tiān', meaning: 'sky/day', emoji: '🌤️' },
        { text: '地', trad: '地', pinyin: 'dì', meaning: 'ground/earth', emoji: '🌍' },
        { text: '大', trad: '大', pinyin: 'dà', meaning: 'big', emoji: '' },
        { text: '小', trad: '小', pinyin: 'xiǎo', meaning: 'small', emoji: '' },
        { text: '上', trad: '上', pinyin: 'shàng', meaning: 'up/above', emoji: '⬆️' },
        { text: '下', trad: '下', pinyin: 'xià', meaning: 'down/below', emoji: '⬇️' },
        { text: '中', trad: '中', pinyin: 'zhōng', meaning: 'middle', emoji: '' },
        { text: '好', trad: '好', pinyin: 'hǎo', meaning: 'good', emoji: '👍' },
        { text: '美', trad: '美', pinyin: 'měi', meaning: 'beautiful', emoji: '😍' },
        { text: '爱', trad: '愛', pinyin: 'ài', meaning: 'love', emoji: '❤️' },
        { text: '家', trad: '家', pinyin: 'jiā', meaning: 'home/family', emoji: '🏠' },
        { text: '学', trad: '學', pinyin: 'xué', meaning: 'learn/study', emoji: '📚' },
        { text: '鸟', trad: '鳥', pinyin: 'niǎo', meaning: 'bird', emoji: '🐦' },
        { text: '鱼', trad: '魚', pinyin: 'yú', meaning: 'fish', emoji: '🐟' },
        { text: '马', trad: '馬', pinyin: 'mǎ', meaning: 'horse', emoji: '🐴' },
        { text: '车', trad: '車', pinyin: 'chē', meaning: 'car', emoji: '🚗' },
        { text: '门', trad: '門', pinyin: 'mén', meaning: 'door', emoji: '🚪' },
        { text: '笔', trad: '筆', pinyin: 'bǐ', meaning: 'pen', emoji: '🖊️' },
        { text: '书', trad: '書', pinyin: 'shū', meaning: 'book', emoji: '📖' },
        { text: '见', trad: '見', pinyin: 'jiàn', meaning: 'see', emoji: '👀' },
        { text: '说', trad: '說', pinyin: 'shuō', meaning: 'speak', emoji: '💬' },
        { text: '读', trad: '讀', pinyin: 'dú', meaning: 'read', emoji: '📖' },
        { text: '写', trad: '寫', pinyin: 'xiě', meaning: 'write', emoji: '✍️' },
        { text: '来', trad: '來', pinyin: 'lái', meaning: 'come', emoji: '➡️' },
        { text: '去', trad: '去', pinyin: 'qù', meaning: 'go', emoji: '⬅️' },
        { text: '吃', trad: '吃', pinyin: 'chī', meaning: 'eat', emoji: '🍴' },
        { text: '喝', trad: '喝', pinyin: 'hē', meaning: 'drink', emoji: '🥤' },
        { text: '睡', trad: '睡', pinyin: 'shuì', meaning: 'sleep', emoji: '😴' },
        { text: '看', trad: '看', pinyin: 'kàn', meaning: 'look', emoji: '👀' },
        { text: '听', trad: '聽', pinyin: 'tīng', meaning: 'listen', emoji: '👂' },
        { text: '走', trad: '走', pinyin: 'zǒu', meaning: 'walk', emoji: '🚶' },
        { text: '跑', trad: '跑', pinyin: 'pǎo', meaning: 'run', emoji: '🏃' },
        { text: '飞', trad: '飛', pinyin: 'fēi', meaning: 'fly', emoji: '✈️' },
        { text: '笑', trad: '笑', pinyin: 'xiào', meaning: 'laugh', emoji: '😄' },
        { text: '哭', trad: '哭', pinyin: 'kū', meaning: 'cry', emoji: '😢' },
        { text: '花', trad: '花', pinyin: 'huā', meaning: 'flower', emoji: '🌸' },
        { text: '草', trad: '草', pinyin: 'cǎo', meaning: 'grass', emoji: '🌿' },
        { text: '叶', trad: '葉', pinyin: 'yè', meaning: 'leaf', emoji: '🍃' },
        { text: '雨', trad: '雨', pinyin: 'yǔ', meaning: 'rain', emoji: '🌧️' },
        { text: '雪', trad: '雪', pinyin: 'xuě', meaning: 'snow', emoji: '❄️' },
        { text: '风', trad: '風', pinyin: 'fēng', meaning: 'wind', emoji: '🌬️' }
    ]
};

// 中文 - 词语
const chineseWords = {
    id: 'zh-words',
    name: '学词语',
    icon: '📖',
    type: 'word',
    emoji: '🛳️',
    items: [
        { text: '爸爸', pinyin: 'bà ba', meaning: 'father', emoji: '👨' },
        { text: '妈妈', pinyin: 'mā ma', meaning: 'mother', emoji: '👩' },
        { text: '哥哥', pinyin: 'gē ge', meaning: 'older brother', emoji: '👦' },
        { text: '姐姐', pinyin: 'jiě jie', meaning: 'older sister', emoji: '👧' },
        { text: '弟弟', pinyin: 'dì di', meaning: 'younger brother', emoji: '🧒' },
        { text: '妹妹', pinyin: 'mèi mei', meaning: 'younger sister', emoji: '👶' },
        { text: '爷爷', pinyin: 'yé ye', meaning: 'grandfather', emoji: '👴' },
        { text: '奶奶', pinyin: 'nǎi nai', meaning: 'grandmother', emoji: '👵' },
        { text: '学校', pinyin: 'xué xiào', meaning: 'school', emoji: '🏫' },
        { text: '老师', pinyin: 'lǎo shī', meaning: 'teacher', emoji: '👩‍🏫' },
        { text: '同学', pinyin: 'tóng xué', meaning: 'classmate', emoji: '🧑‍🎓' },
        { text: '朋友', pinyin: 'péng you', meaning: 'friend', emoji: '🤝' },
        { text: '水果', pinyin: 'shuǐ guǒ', meaning: 'fruit', emoji: '🍎' },
        { text: '蔬菜', pinyin: 'shū cài', meaning: 'vegetable', emoji: '🥕' },
        { text: '牛奶', pinyin: 'niú nǎi', meaning: 'milk', emoji: '🥛' },
        { text: '面包', pinyin: 'miàn bāo', meaning: 'bread', emoji: '🍞' },
        { text: '小狗', pinyin: 'xiǎo gǒu', meaning: 'puppy', emoji: '🐶' },
        { text: '小猫', pinyin: 'xiǎo māo', meaning: 'kitten', emoji: '🐱' },
        { text: '小鸟', pinyin: 'xiǎo niǎo', meaning: 'bird', emoji: '🐦' },
        { text: '鱼儿', pinyin: 'yú ér', meaning: 'fish', emoji: '🐟' },
        { text: '花儿', pinyin: 'huā ér', meaning: 'flower', emoji: '🌸' },
        { text: '月亮', pinyin: 'yuè liang', meaning: 'moon', emoji: '🌙' },
        { text: '太阳', pinyin: 'tài yáng', meaning: 'sun', emoji: '☀️' },
        { text: '星星', pinyin: 'xīng xing', meaning: 'star', emoji: '⭐' },
        { text: '房子', pinyin: 'fáng zi', meaning: 'house', emoji: '🏠' },
        { text: '车子', pinyin: 'chē zi', meaning: 'car', emoji: '🚗' },
        { text: '飞机', pinyin: 'fēi jī', meaning: 'airplane', emoji: '✈️' },
        { text: '火车', pinyin: 'huǒ chē', meaning: 'train', emoji: '🚂' },
        { text: '雨伞', pinyin: 'yǔ sǎn', meaning: 'umbrella', emoji: '☂️' },
        { text: '书包', pinyin: 'shū bāo', meaning: 'backpack', emoji: '🎒' },
        { text: '铅笔', pinyin: 'qiān bǐ', meaning: 'pencil', emoji: '✏️' },
        { text: '书本', pinyin: 'shū běn', meaning: 'book', emoji: '📚' },
        { text: '桌子', pinyin: 'zhuō zi', meaning: 'table', emoji: '🪑' },
        { text: '椅子', pinyin: 'yǐ zi', meaning: 'chair', emoji: '🪑' },
        { text: '早上', pinyin: 'zǎo shang', meaning: 'morning', emoji: '🌅' },
        { text: '晚上', pinyin: 'wǎn shang', meaning: 'evening', emoji: '🌆' },
        { text: '春天', pinyin: 'chūn tiān', meaning: 'spring', emoji: '🌱' },
        { text: '夏天', pinyin: 'xià tiān', meaning: 'summer', emoji: '🌞' },
        { text: '秋天', pinyin: 'qiū tiān', meaning: 'autumn', emoji: '🍂' },
        { text: '冬天', pinyin: 'dōng tiān', meaning: 'winter', emoji: '⛄' }
    ]
};

// 中文 - 反义词
const chineseAntonyms = {
    id: 'zh-antonyms',
    name: '学近反义词',
    icon: '↔️',
    type: 'pair',
    mode: 'antonym',
    emoji: '🎮',
    items: [
        { left: '大', leftPinyin: 'dà', right: '小', rightPinyin: 'xiǎo', emoji: '' },
        { left: '上', leftPinyin: 'shàng', right: '下', rightPinyin: 'xià', emoji: '⬆️' },
        { left: '左', leftPinyin: 'zuǒ', right: '右', rightPinyin: 'yòu', emoji: '↔️' },
        { left: '前', leftPinyin: 'qián', right: '后', rightPinyin: 'hòu', emoji: '➡️' },
        { left: '冷', leftPinyin: 'lěng', right: '热', rightPinyin: 'rè', emoji: '🥶' },
        { left: '快', leftPinyin: 'kuài', right: '慢', rightPinyin: 'màn', emoji: '🐢' },
        { left: '高', leftPinyin: 'gāo', right: '低', rightPinyin: 'dī', emoji: '📏' },
        { left: '长', leftPinyin: 'cháng', right: '短', rightPinyin: 'duǎn', emoji: '📐' },
        { left: '多', leftPinyin: 'duō', right: '少', rightPinyin: 'shǎo', emoji: '🔢' },
        { left: '好', leftPinyin: 'hǎo', right: '坏', rightPinyin: 'huài', emoji: '👍' },
        { left: '美', leftPinyin: 'měi', right: '丑', rightPinyin: 'chǒu', emoji: '😍' },
        { left: '明', leftPinyin: 'míng', right: '暗', rightPinyin: 'àn', emoji: '💡' },
        { left: '新', leftPinyin: 'xīn', right: '旧', rightPinyin: 'jiù', emoji: '✨' },
        { left: '干', leftPinyin: 'gān', right: '湿', rightPinyin: 'shī', emoji: '💧' },
        { left: '轻', leftPinyin: 'qīng', right: '重', rightPinyin: 'zhòng', emoji: '⚖️' },
        { left: '软', leftPinyin: 'ruǎn', right: '硬', rightPinyin: 'yìng', emoji: '🧸' },
        { left: '甜', leftPinyin: 'tián', right: '苦', rightPinyin: 'kǔ', emoji: '🍬' },
        { left: '爱', leftPinyin: 'ài', right: '恨', rightPinyin: 'hèn', emoji: '❤️' },
        { left: '笑', leftPinyin: 'xiào', right: '哭', rightPinyin: 'kū', emoji: '😄' },
        { left: '来', leftPinyin: 'lái', right: '去', rightPinyin: 'qù', emoji: '🚶' },
        // 多字反义词（与单字对混合出题）
        { left: '美丽', leftPinyin: 'měi lì', right: '丑陋', rightPinyin: 'chǒu lòu', emoji: '😍' },
        { left: '高兴', leftPinyin: 'gāo xìng', right: '难过', rightPinyin: 'nán guò', emoji: '😄' },
        { left: '温暖', leftPinyin: 'wēn nuǎn', right: '寒冷', rightPinyin: 'hán lěng', emoji: '🌞' },
        { left: '干净', leftPinyin: 'gān jìng', right: '肮脏', rightPinyin: 'āng zāng', emoji: '🧼' },
        { left: '安静', leftPinyin: 'ān jìng', right: '吵闹', rightPinyin: 'chǎo nào', emoji: '🤫' },
        { left: '勇敢', leftPinyin: 'yǒng gǎn', right: '胆小', rightPinyin: 'dǎn xiǎo', emoji: '🦁' },
        { left: '勤奋', leftPinyin: 'qín fèn', right: '懒惰', rightPinyin: 'lǎn duò', emoji: '📖' },
        { left: '宽阔', leftPinyin: 'kuān kuò', right: '狭窄', rightPinyin: 'xiá zhǎi', emoji: '🛣️' },
        { left: '明亮', leftPinyin: 'míng liàng', right: '黑暗', rightPinyin: 'hēi àn', emoji: '💡' },
        { left: '昂贵', leftPinyin: 'áng guì', right: '便宜', rightPinyin: 'pián yi', emoji: '💰' }
    ]
};

// 中文 - 同义词
const chineseSynonyms = {
    id: 'zh-synonyms',
    name: '学同义词',
    icon: '✨',
    type: 'pair',
    mode: 'synonym',
    emoji: '🌟',
    hiddenInMenu: true,
    items: [
        { left: '大', leftPinyin: 'dà', right: '巨', rightPinyin: 'jù', emoji: '' },
        { left: '小', leftPinyin: 'xiǎo', right: '微', rightPinyin: 'wēi', emoji: '' },
        { left: '好', leftPinyin: 'hǎo', right: '佳', rightPinyin: 'jiā', emoji: '👍' },
        { left: '美', leftPinyin: 'měi', right: '丽', rightPinyin: 'lì', emoji: '😍' },
        { left: '快', leftPinyin: 'kuài', right: '速', rightPinyin: 'sù', emoji: '⚡' },
        { left: '走', leftPinyin: 'zǒu', right: '行', rightPinyin: 'xíng', emoji: '🚶' },
        { left: '看', leftPinyin: 'kàn', right: '望', rightPinyin: 'wàng', emoji: '👀' },
        { left: '说', leftPinyin: 'shuō', right: '讲', rightPinyin: 'jiǎng', emoji: '💬' },
        { left: '吃', leftPinyin: 'chī', right: '食', rightPinyin: 'shí', emoji: '🍴' },
        { left: '喝', leftPinyin: 'hē', right: '饮', rightPinyin: 'yǐn', emoji: '🥤' },
        { left: '学', leftPinyin: 'xué', right: '习', rightPinyin: 'xí', emoji: '📚' },
        { left: '做', leftPinyin: 'zuò', right: '干', rightPinyin: 'gàn', emoji: '🛠️' },
        { left: '买', leftPinyin: 'mǎi', right: '购', rightPinyin: 'gòu', emoji: '💰' },
        { left: '卖', leftPinyin: 'mài', right: '售', rightPinyin: 'shòu', emoji: '🛍️' },
        { left: '住', leftPinyin: 'zhù', right: '居', rightPinyin: 'jū', emoji: '🏠' },
        { left: '爱', leftPinyin: 'ài', right: '喜', rightPinyin: 'xǐ', emoji: '❤️' },
        { left: '怕', leftPinyin: 'pà', right: '惧', rightPinyin: 'jù', emoji: '😱' },
        { left: '选', leftPinyin: 'xuǎn', right: '择', rightPinyin: 'zé', emoji: '✅' },
        { left: '送', leftPinyin: 'sòng', right: '赠', rightPinyin: 'zèng', emoji: '🎁' },
        { left: '帮', leftPinyin: 'bāng', right: '助', rightPinyin: 'zhù', emoji: '🤝' },
        // 多字同义词（与单字对混合出题）
        { left: '高兴', leftPinyin: 'gāo xìng', right: '快乐', rightPinyin: 'kuài lè', emoji: '😄' },
        { left: '美丽', leftPinyin: 'měi lì', right: '漂亮', rightPinyin: 'piào liang', emoji: '🌸' },
        { left: '快速', leftPinyin: 'kuài sù', right: '迅速', rightPinyin: 'xùn sù', emoji: '⚡' },
        { left: '害怕', leftPinyin: 'hài pà', right: '恐惧', rightPinyin: 'kǒng jù', emoji: '😱' },
        { left: '安静', leftPinyin: 'ān jìng', right: '宁静', rightPinyin: 'níng jìng', emoji: '🤫' },
        { left: '巨大', leftPinyin: 'jù dà', right: '庞大', rightPinyin: 'páng dà', emoji: '🐘' },
        { left: '聪明', leftPinyin: 'cōng ming', right: '机智', rightPinyin: 'jī zhì', emoji: '💡' },
        { left: '著名', leftPinyin: 'zhù míng', right: '有名', rightPinyin: 'yǒu míng', emoji: '⭐' }
    ]
};

// 中文 - 成语
const chineseIdioms = {
    id: 'zh-idioms',
    name: '学成语',
    icon: '🎋',
    type: 'word',
    emoji: '🐉',
    items: [
        { text: '画蛇添足', pinyin: 'huà shé tiān zú', meaning: '画蛇多画脚', emoji: '🐍' },
        { text: '守株待兔', pinyin: 'shǒu zhū dài tù', meaning: '守着树等兔子', emoji: '🐰' },
        { text: '井底之蛙', pinyin: 'jǐng dǐ zhī wā', meaning: '井底的青蛙', emoji: '🐸' },
        { text: '亡羊补牢', pinyin: 'wáng yáng bǔ láo', meaning: '丢羊补羊圈', emoji: '🐑' },
        { text: '掩耳盗铃', pinyin: 'yǎn ěr dào líng', meaning: '捂耳朵偷铃铛', emoji: '🔔' },
        { text: '狐假虎威', pinyin: 'hú jiǎ hǔ wēi', meaning: '狐狸借老虎威风', emoji: '🦊' },
        { text: '叶公好龙', pinyin: 'yè gōng hào lóng', meaning: '叶公喜欢龙', emoji: '🐲' },
        { text: '自相矛盾', pinyin: 'zì xiāng máo dùn', meaning: '自己矛盾', emoji: '🛡️' },
        { text: '刻舟求剑', pinyin: 'kè zhōu qiú jiàn', meaning: '刻船找剑', emoji: '⚔️' },
        { text: '杯弓蛇影', pinyin: 'bēi gōng shé yǐng', meaning: '杯子里的弓像蛇', emoji: '🍷' },
        { text: '对牛弹琴', pinyin: 'duì niú tán qín', meaning: '对着牛弹琴', emoji: '🐄' },
        { text: '熟能生巧', pinyin: 'shú néng shēng qiǎo', meaning: '熟练了就巧', emoji: '🎯' },
        { text: '勤学苦练', pinyin: 'qín xué kǔ liàn', meaning: '勤劳学习苦练习', emoji: '📖' },
        { text: '一心一意', pinyin: 'yī xīn yī yì', meaning: '专心', emoji: '💖' },
        { text: '三心二意', pinyin: 'sān xīn èr yì', meaning: '不专心', emoji: '💔' },
        { text: '五颜六色', pinyin: 'wǔ yán liù sè', meaning: '颜色很多', emoji: '🌈' },
        { text: '七上八下', pinyin: 'qī shàng bā xià', meaning: '心里不安', emoji: '🎢' },
        { text: '九牛一毛', pinyin: 'jiǔ niú yī máo', meaning: '很少一点', emoji: '🐂' },
        { text: '一鸣惊人', pinyin: 'yī míng jīng rén', meaning: '一下子出名', emoji: '🦅' },
        { text: '马到成功', pinyin: 'mǎ dào chéng gōng', meaning: '马上成功', emoji: '🐎' },
        { text: '心想事成', pinyin: 'xīn xiǎng shì chéng', meaning: '想的都成', emoji: '💫' },
        { text: '万事如意', pinyin: 'wàn shì rú yì', meaning: '一切都好', emoji: '🎊' },
        { text: '一帆风顺', pinyin: 'yī fān fēng shùn', meaning: '一路顺利', emoji: '⛵' },
        { text: '步步高升', pinyin: 'bù bù gāo shēng', meaning: '一步步升', emoji: '🪜' }
    ]
};

// 中文 - 词句组合（简单短语）
const chinesePhrases = {
    id: 'zh-phrases',
    name: '词句组合',
    icon: '💝',
    type: 'phrase',
    emoji: '🎁',
    items: [
        { text: '太阳出来了', pinyin: 'tài yáng chū lái le', meaning: '太阳☀️', emoji: '☀️' },
        { text: '花儿开了', pinyin: 'huā ér kāi le', meaning: '花🌸', emoji: '🌸' },
        { text: '小鸟飞了', pinyin: 'xiǎo niǎo fēi le', meaning: '鸟🐦', emoji: '🐦' },
        { text: '下雨了', pinyin: 'xià yǔ le', meaning: '雨🌧️', emoji: '🌧️' },
        { text: '下雪了', pinyin: 'xià xuě le', meaning: '雪❄️', emoji: '❄️' },
        { text: '我是小学生', pinyin: 'wǒ shì xiǎo xué shēng', meaning: '我👦', emoji: '👦' },
        { text: '我爱妈妈', pinyin: 'wǒ ài mā ma', meaning: '爱❤️', emoji: '❤️' },
        { text: '我爱爸爸', pinyin: 'wǒ ài bà ba', meaning: '爱❤️', emoji: '❤️' },
        { text: '好好学习', pinyin: 'hǎo hǎo xué xí', meaning: '学📚', emoji: '📚' },
        { text: '天天向上', pinyin: 'tiān tiān xiàng shàng', meaning: '上⬆️', emoji: '⬆️' },
        { text: '我喜欢吃苹果', pinyin: 'wǒ xǐ huān chī píng guǒ', meaning: '苹果🍎', emoji: '🍎' },
        { text: '小猫在睡觉', pinyin: 'xiǎo māo zài shuì jiào', meaning: '猫🐱', emoji: '🐱' },
        { text: '小狗跑很快', pinyin: 'xiǎo gǒu pǎo hěn kuài', meaning: '狗🐶', emoji: '🐶' },
        { text: '大鱼在水里', pinyin: 'dà yú zài shuǐ lǐ', meaning: '鱼🐟', emoji: '🐟' },
        { text: '月亮圆又圆', pinyin: 'yuè liang yuán yòu yuán', meaning: '月🌙', emoji: '🌙' },
        { text: '星星眨眼睛', pinyin: 'xīng xing zhǎ yǎn jing', meaning: '星⭐', emoji: '⭐' },
        { text: '我们是朋友', pinyin: 'wǒ men shì péng you', meaning: '友🤝', emoji: '🤝' },
        { text: '老师真好', pinyin: 'lǎo shī zhēn hǎo', meaning: '师👩‍🏫', emoji: '👩‍🏫' },
        { text: '校园真美丽', pinyin: 'xiào yuán zhēn měi lì', meaning: '校🏫', emoji: '🏫' },
        { text: '春天来了', pinyin: 'chūn tiān lái le', meaning: '春🌱', emoji: '🌱' },
        { text: '夏天很热', pinyin: 'xià tiān hěn rè', meaning: '夏🌞', emoji: '🌞' },
        { text: '秋天丰收', pinyin: 'qiū tiān fēng shōu', meaning: '秋🍂', emoji: '🍂' },
        { text: '冬天很冷', pinyin: 'dōng tiān hěn lěng', meaning: '冬⛄', emoji: '⛄' },
        { text: '我长大了', pinyin: 'wǒ zhǎng dà le', meaning: '长📈', emoji: '📈' }
    ]
};

// 中文 - 古诗（完整诗作，按句推进；全部为公有领域）
// 每条 = 一首完整的诗：text 为整首（句间用「。」分隔，供朗读/题面使用），
// lines 为逐句原文，pinyins 为逐句拼音（空格分隔，与句内汉字逐字对齐）。
// 静态排序 / 点击拼句会按句推进：拼对一句锁定一句，全部句完成才算命中。
const chinesePoems = {
    id: 'zh-poems',
    name: '学古诗',
    icon: '📜',
    type: 'phrase',
    playMode: 'static-order',
    emoji: '📜',
    items: [
        {
            title: '静夜思', author: '李白', emoji: '🌙',
            text: '床前明月光。疑是地上霜。举头望明月。低头思故乡。',
            trad: '床前明月光。疑是地上霜。舉頭望明月。低頭思故鄉。',
            lines: ['床前明月光', '疑是地上霜', '举头望明月', '低头思故乡'],
            pinyins: ['chuáng qián míng yuè guāng', 'yí shì dì shàng shuāng', 'jǔ tóu wàng míng yuè', 'dī tóu sī gù xiāng']
        },
        {
            title: '春晓', author: '孟浩然', emoji: '🌱',
            text: '春眠不觉晓。处处闻啼鸟。夜来风雨声。花落知多少。',
            trad: '春眠不覺曉。處處聞啼鳥。夜來風雨聲。花落知多少。',
            lines: ['春眠不觉晓', '处处闻啼鸟', '夜来风雨声', '花落知多少'],
            pinyins: ['chūn mián bù jué xiǎo', 'chù chù wén tí niǎo', 'yè lái fēng yǔ shēng', 'huā luò zhī duō shǎo']
        },
        {
            title: '咏鹅', author: '骆宾王', emoji: '🦢',
            text: '鹅鹅鹅。曲项向天歌。白毛浮绿水。红掌拨清波。',
            trad: '鵝鵝鵝。曲項向天歌。白毛浮綠水。紅掌撥清波。',
            lines: ['鹅鹅鹅', '曲项向天歌', '白毛浮绿水', '红掌拨清波'],
            pinyins: ['é é é', 'qū xiàng xiàng tiān gē', 'bái máo fú lǜ shuǐ', 'hóng zhǎng bō qīng bō']
        },
        {
            title: '登鹳雀楼', author: '王之涣', emoji: '🏯',
            text: '白日依山尽。黄河入海流。欲穷千里目。更上一层楼。',
            trad: '白日依山盡。黃河入海流。欲窮千里目。更上一層樓。',
            lines: ['白日依山尽', '黄河入海流', '欲穷千里目', '更上一层楼'],
            pinyins: ['bái rì yī shān jìn', 'huáng hé rù hǎi liú', 'yù qióng qiān lǐ mù', 'gèng shàng yī céng lóu']
        },
        {
            title: '悯农', author: '李绅', emoji: '🌾',
            text: '锄禾日当午。汗滴禾下土。谁知盘中餐。粒粒皆辛苦。',
            trad: '鋤禾日當午。汗滴禾下土。誰知盤中餐。粒粒皆辛苦。',
            lines: ['锄禾日当午', '汗滴禾下土', '谁知盘中餐', '粒粒皆辛苦'],
            pinyins: ['chú hé rì dāng wǔ', 'hàn dī hé xià tǔ', 'shuí zhī pán zhōng cān', 'lì lì jiē xīn kǔ']
        },
        {
            title: '池上', author: '白居易', emoji: '🪷',
            text: '小娃撑小艇。偷采白莲回。不解藏踪迹。浮萍一道开。',
            trad: '小娃撐小艇。偷採白蓮回。不解藏蹤跡。浮萍一道開。',
            lines: ['小娃撑小艇', '偷采白莲回', '不解藏踪迹', '浮萍一道开'],
            pinyins: ['xiǎo wá chēng xiǎo tǐng', 'tōu cǎi bái lián huí', 'bù jiě cáng zōng jì', 'fú píng yī dào kāi']
        },
        {
            title: '江雪', author: '柳宗元', emoji: '❄️',
            text: '千山鸟飞绝。万径人踪灭。孤舟蓑笠翁。独钓寒江雪。',
            trad: '千山鳥飛絕。萬徑人蹤滅。孤舟蓑笠翁。獨釣寒江雪。',
            lines: ['千山鸟飞绝', '万径人踪灭', '孤舟蓑笠翁', '独钓寒江雪'],
            pinyins: ['qiān shān niǎo fēi jué', 'wàn jìng rén zōng miè', 'gū zhōu suō lì wēng', 'dú diào hán jiāng xuě']
        },
        {
            title: '画', author: '王维', emoji: '🖼️',
            text: '远看山有色。近听水无声。春去花还在。人来鸟不惊。',
            trad: '遠看山有色。近聽水無聲。春去花還在。人來鳥不驚。',
            lines: ['远看山有色', '近听水无声', '春去花还在', '人来鸟不惊'],
            pinyins: ['yuǎn kàn shān yǒu sè', 'jìn tīng shuǐ wú shēng', 'chūn qù huā hái zài', 'rén lái niǎo bù jīng']
        },
        {
            title: '风', author: '李峤', emoji: '🍃',
            text: '解落三秋叶。能开二月花。过江千尺浪。入竹万竿斜。',
            trad: '解落三秋葉。能開二月花。過江千尺浪。入竹萬竿斜。',
            lines: ['解落三秋叶', '能开二月花', '过江千尺浪', '入竹万竿斜'],
            pinyins: ['jiě luò sān qiū yè', 'néng kāi èr yuè huā', 'guò jiāng qiān chǐ làng', 'rù zhú wàn gān xié']
        },
        {
            title: '所见', author: '袁枚', emoji: '🐂',
            text: '牧童骑黄牛。歌声振林樾。意欲捕鸣蝉。忽然闭口立。',
            trad: '牧童騎黃牛。歌聲振林樾。意欲捕鳴蟬。忽然閉口立。',
            lines: ['牧童骑黄牛', '歌声振林樾', '意欲捕鸣蝉', '忽然闭口立'],
            pinyins: ['mù tóng qí huáng niú', 'gē shēng zhèn lín yuè', 'yì yù bǔ míng chán', 'hū rán bì kǒu lì']
        },
        {
            title: '古朗月行（节选）', author: '李白', emoji: '🌕',
            text: '小时不识月。呼作白玉盘。又疑瑶台镜。飞在青云端。',
            trad: '小時不識月。呼作白玉盤。又疑瑤臺鏡。飛在青雲端。',
            lines: ['小时不识月', '呼作白玉盘', '又疑瑶台镜', '飞在青云端'],
            pinyins: ['xiǎo shí bù shí yuè', 'hū zuò bái yù pán', 'yòu yí yáo tái jìng', 'fēi zài qīng yún duān']
        },
        {
            title: '村居', author: '高鼎', emoji: '🪁',
            text: '草长莺飞二月天。拂堤杨柳醉春烟。儿童散学归来早。忙趁东风放纸鸢。',
            trad: '草長鶯飛二月天。拂堤楊柳醉春煙。兒童散學歸來早。忙趁東風放紙鳶。',
            lines: ['草长莺飞二月天', '拂堤杨柳醉春烟', '儿童散学归来早', '忙趁东风放纸鸢'],
            pinyins: ['cǎo zhǎng yīng fēi èr yuè tiān', 'fú dī yáng liǔ zuì chūn yān', 'ér tóng sàn xué guī lái zǎo', 'máng chèn dōng fēng fàng zhǐ yuān']
        },
        {
            title: '赠汪伦', author: '李白', emoji: '⛵',
            text: '李白乘舟将欲行。忽闻岸上踏歌声。桃花潭水深千尺。不及汪伦送我情。',
            trad: '李白乘舟將欲行。忽聞岸上踏歌聲。桃花潭水深千尺。不及汪倫送我情。',
            lines: ['李白乘舟将欲行', '忽闻岸上踏歌声', '桃花潭水深千尺', '不及汪伦送我情'],
            pinyins: ['lǐ bái chéng zhōu jiāng yù xíng', 'hū wén àn shàng tà gē shēng', 'táo huā tán shuǐ shēn qiān chǐ', 'bù jí wāng lún sòng wǒ qíng']
        }
    ]
};

// 按语言分组的主题数据（种子数据 + fallback）
const topicsByLanguage = {
    en: [englishAlphabet, englishWords, englishCommon, englishSentences, englishDialogues],
    zh: [chinesePinyin, chineseChars, chineseWords, chineseAntonyms, chineseSynonyms, chineseIdioms, chinesePhrases, chinesePoems]
};

// 显式暴露到 window，供 ui.js / game.js 等 IIFE 模块访问
// （const/let/var 在 script 标签里不会自动挂到 window）
// data-loader.js 加载后会自动用分片数据替换这里的内容（如可用）
window.topicsByLanguage = topicsByLanguage;
