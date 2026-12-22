// Версия виджета (используется для сброса кэша в OBS и отображения в панели).
window.LC_VERSION = '2.1.0';

// Все настройки оверлея по умолчанию.
// Большинство параметров (дизайн, шрифт, звуки, тексты чата) можно менять прямо в admin.html.
window.LC_CONFIG = {
  // Общий публичный Client ID приложения (тип клиента: Public, без секрета).
  // При желании можно переопределить в расширенных настройках admin.html.
  clientId: 'uoyq1km34qf0neqhrzhn0rag7ozfqf',

  // Точное название награды за баллы канала (регистр не важен).
  rewardTitle: 'Отметка',

  // ID выбранной награды Twitch (заполняется автоматически при выборе или создании в admin.html).
  rewardId: '',

  totalStamps: 10,

  card: {
    image: 'assets/card.svg', // любой png/jpg/webp/svg/gif
    width: 900,               // ширина карточки в px
    aspect: 1.6,              // ширина / высота картинки
    position: 'center',       // center | bottom-left | bottom-center | bottom-right | top-left | top-center | top-right
    scale: 1,                 // масштаб карточки (0.5 – 1.3)
  },

  stamp: {
    image: 'assets/stamp.svg',
    emptyImage: '',           // картинка пустого слота; '' = полупрозрачный кружок
    size: 13,                 // % от ширины карточки
    maxTilt: 15,              // случайный наклон штампа, градусы
  },

  // Центры слотов в % от размеров карточки (x — слева, y — сверху).
  slots: [
    { x: 14, y: 50 }, { x: 32, y: 50 }, { x: 50, y: 50 }, { x: 68, y: 50 }, { x: 86, y: 50 },
    { x: 14, y: 74 }, { x: 32, y: 74 }, { x: 50, y: 74 }, { x: 68, y: 74 }, { x: 86, y: 74 },
  ],

  // Тексты и их позиции в % от размеров карточки.
  texts: {
    title: 'Карта Лояльности',
    owner: '{name}',
    footer: 'Заполни все десять получи мемкоины',
    complete: 'Карточка заполнена!',
    font: '"Montserrat", sans-serif',
    color: '#594a9c',
  },
  layout: {
    title: { x: 50, y: 12 },
    owner: { x: 50, y: 28 },
    footer: { x: 50, y: 92 },
  },

  // Уровни лояльности по номеру текущей карточки (minCard).
  tiers: [
    { id: 'normal',  name: 'Обычная',    minCard: 1 },
    { id: 'bronze',  name: 'Бронзовая',  minCard: 2 },
    { id: 'silver',  name: 'Серебряная', minCard: 5 },
    { id: 'gold',    name: 'Золотая',    minCard: 10 },
    { id: 'diamond', name: 'Алмазная',   minCard: 15 },
  ],

  // Интеграция с чатом Twitch (сообщения, команда !card и триггеры для каналов без Компаньона).
  chat: {
    enabled: true,
    command: '!card',
    cooldownSec: 10,
    showCardOnCommand: false,
    showCardCooldownSec: 15,
    notifyStamp: true,
    notifyComplete: true,
    onStamp: '@{name} ставит отметку ({stamps}/{total})! Карточка: {tier}',
    onComplete: '🎉 @{name} полностью закрывает карточку ({tier}) и получает мемкоины! Всего собрано: {completed}',
    onCommand: '@{name}, у тебя {stamps}/{total} отметок. Текущая карточка: {tier} (собрано: {completed})',
    onCommandEmpty: '@{name}, у тебя пока нет отметок. Активируй награду «Отметка», чтобы открыть свою карточку!',
    checkinEnabled: false,
    checkinCommand: '!отметка',
    checkinCooldownHours: 20,
    onCheckinCooldown: '@{name}, ты уже отмечался недавно! Попробуй позже.',
    modStampEnabled: false,
    modStampCommand: '!stamp',
  },

  // Встроенные пресеты (preset:...) или путь к своему файлу (mp3/ogg/wav).
  sounds: {
    stamp: 'preset:stamp',
    complete: 'preset:fanfare',
    volume: 0.6,
  },

  timing: {
    holdMs: 2500,     // сколько карточка висит после штампа
    completeMs: 4500, // сколько длится праздник на последнем штампе
  },

  // Только для проверки через Twitch CLI. В бою оставить пустым.
  debug: {
    wsUrl: '',
    subscriptionsUrl: '',
  },
};
