// The vocabulary of the language games (matching, vocabulary quiz, flashcards): the same words in
// five languages, by theme. Nouns carry their article in French, Spanish and Italian (it is part of
// what there is to learn); Russian has none. One line per word: en|fr|es|it|ru.
export const VOCAB_LANGS = {
  en: { label: "English", speech: "en-US" },
  fr: { label: "Français", speech: "fr-FR" },
  es: { label: "Español", speech: "es-ES" },
  it: { label: "Italiano", speech: "it-IT" },
  ru: { label: "Русский", speech: "ru-RU" }
};
const ORDER = ["en", "fr", "es", "it", "ru"];

const THEMES = {
  animals: ["Animals", `
dog|le chien|el perro|il cane|собака
cat|le chat|el gato|il gatto|кошка
horse|le cheval|el caballo|il cavallo|лошадь
cow|la vache|la vaca|la mucca|корова
bird|l'oiseau|el pájaro|l'uccello|птица
fish|le poisson|el pez|il pesce|рыба
mouse|la souris|el ratón|il topo|мышь
rabbit|le lapin|el conejo|il coniglio|кролик
bear|l'ours|el oso|l'orso|медведь
wolf|le loup|el lobo|il lupo|волк
fox|le renard|el zorro|la volpe|лиса
pig|le cochon|el cerdo|il maiale|свинья`],
  food: ["Food and drink", `
bread|le pain|el pan|il pane|хлеб
water|l'eau|el agua|l'acqua|вода
milk|le lait|la leche|il latte|молоко
cheese|le fromage|el queso|il formaggio|сыр
apple|la pomme|la manzana|la mela|яблоко
egg|l'œuf|el huevo|l'uovo|яйцо
meat|la viande|la carne|la carne|мясо
rice|le riz|el arroz|il riso|рис
soup|la soupe|la sopa|la zuppa|суп
coffee|le café|el café|il caffè|кофе
tea|le thé|el té|il tè|чай
sugar|le sucre|el azúcar|lo zucchero|сахар`],
  family: ["Family and people", `
mother|la mère|la madre|la madre|мать
father|le père|el padre|il padre|отец
sister|la sœur|la hermana|la sorella|сестра
brother|le frère|el hermano|il fratello|брат
son|le fils|el hijo|il figlio|сын
daughter|la fille|la hija|la figlia|дочь
grandmother|la grand-mère|la abuela|la nonna|бабушка
grandfather|le grand-père|el abuelo|il nonno|дедушка
husband|le mari|el marido|il marito|муж
wife|la femme|la esposa|la moglie|жена
child|l'enfant|el niño|il bambino|ребёнок
friend|l'ami|el amigo|l'amico|друг`],
  body: ["The body", `
head|la tête|la cabeza|la testa|голова
hand|la main|la mano|la mano|рука
eye|l'œil|el ojo|l'occhio|глаз
mouth|la bouche|la boca|la bocca|рот
nose|le nez|la nariz|il naso|нос
ear|l'oreille|la oreja|l'orecchio|ухо
foot|le pied|el pie|il piede|нога
heart|le cœur|el corazón|il cuore|сердце
hair|les cheveux|el pelo|i capelli|волосы
tooth|la dent|el diente|il dente|зуб
back|le dos|la espalda|la schiena|спина
knee|le genou|la rodilla|il ginocchio|колено`],
  colours: ["Colours", `
red|rouge|rojo|rosso|красный
blue|bleu|azul|blu|синий
green|vert|verde|verde|зелёный
yellow|jaune|amarillo|giallo|жёлтый
black|noir|negro|nero|чёрный
white|blanc|blanco|bianco|белый
orange|orange|naranja|arancione|оранжевый
pink|rose|rosa|rosa|розовый
purple|violet|morado|viola|фиолетовый
grey|gris|gris|grigio|серый
brown|marron|marrón|marrone|коричневый
light blue|bleu clair|azul claro|azzurro|голубой`],
  numbers: ["Numbers", `
one|un|uno|uno|один
two|deux|dos|due|два
three|trois|tres|tre|три
four|quatre|cuatro|quattro|четыре
five|cinq|cinco|cinque|пять
six|six|seis|sei|шесть
seven|sept|siete|sette|семь
eight|huit|ocho|otto|восемь
nine|neuf|nueve|nove|девять
ten|dix|diez|dieci|десять
hundred|cent|cien|cento|сто
thousand|mille|mil|mille|тысяча`],
  time: ["Time", `
day|le jour|el día|il giorno|день
night|la nuit|la noche|la notte|ночь
week|la semaine|la semana|la settimana|неделя
month|le mois|el mes|il mese|месяц
year|l'année|el año|l'anno|год
hour|l'heure|la hora|l'ora|час
today|aujourd'hui|hoy|oggi|сегодня
tomorrow|demain|mañana|domani|завтра
yesterday|hier|ayer|ieri|вчера
morning|le matin|la mañana|la mattina|утро
Monday|lundi|lunes|lunedì|понедельник
Sunday|dimanche|domingo|domenica|воскресенье`],
  home: ["At home", `
house|la maison|la casa|la casa|дом
door|la porte|la puerta|la porta|дверь
window|la fenêtre|la ventana|la finestra|окно
table|la table|la mesa|il tavolo|стол
chair|la chaise|la silla|la sedia|стул
bed|le lit|la cama|il letto|кровать
kitchen|la cuisine|la cocina|la cucina|кухня
bathroom|la salle de bain|el baño|il bagno|ванная
key|la clé|la llave|la chiave|ключ
lamp|la lampe|la lámpara|la lampada|лампа
book|le livre|el libro|il libro|книга
garden|le jardin|el jardín|il giardino|сад`],
  nature: ["Nature and weather", `
sun|le soleil|el sol|il sole|солнце
moon|la lune|la luna|la luna|луна
sea|la mer|el mar|il mare|море
river|la rivière|el río|il fiume|река
mountain|la montagne|la montaña|la montagna|гора
tree|l'arbre|el árbol|l'albero|дерево
flower|la fleur|la flor|il fiore|цветок
rain|la pluie|la lluvia|la pioggia|дождь
snow|la neige|la nieve|la neve|снег
wind|le vent|el viento|il vento|ветер
forest|la forêt|el bosque|il bosco|лес
sky|le ciel|el cielo|il cielo|небо`],
  travel: ["Travel", `
train|le train|el tren|il treno|поезд
plane|l'avion|el avión|l'aereo|самолёт
car|la voiture|el coche|la macchina|машина
bus|le bus|el autobús|l'autobus|автобус
ticket|le billet|el billete|il biglietto|билет
station|la gare|la estación|la stazione|вокзал
airport|l'aéroport|el aeropuerto|l'aeroporto|аэропорт
hotel|l'hôtel|el hotel|l'albergo|гостиница
street|la rue|la calle|la strada|улица
map|la carte|el mapa|la mappa|карта
suitcase|la valise|la maleta|la valigia|чемодан
passport|le passeport|el pasaporte|il passaporto|паспорт`],
  clothes: ["Clothes", `
shirt|la chemise|la camisa|la camicia|рубашка
trousers|le pantalon|el pantalón|i pantaloni|брюки
dress|la robe|el vestido|il vestito|платье
shoe|la chaussure|el zapato|la scarpa|ботинок
hat|le chapeau|el sombrero|il cappello|шляпа
coat|le manteau|el abrigo|il cappotto|пальто
skirt|la jupe|la falda|la gonna|юбка
sock|la chaussette|el calcetín|il calzino|носок
glove|le gant|el guante|il guanto|перчатка
scarf|l'écharpe|la bufanda|la sciarpa|шарф
jacket|la veste|la chaqueta|la giacca|куртка
belt|la ceinture|el cinturón|la cintura|ремень`],
  verbs: ["Everyday verbs", `
to eat|manger|comer|mangiare|есть
to drink|boire|beber|bere|пить
to sleep|dormir|dormir|dormire|спать
to speak|parler|hablar|parlare|говорить
to read|lire|leer|leggere|читать
to write|écrire|escribir|scrivere|писать
to go|aller|ir|andare|идти
to come|venir|venir|venire|приходить
to see|voir|ver|vedere|видеть
to love|aimer|amar|amare|любить
to work|travailler|trabajar|lavorare|работать
to play|jouer|jugar|giocare|играть`],
  adjectives: ["Describing words", `
big|grand|grande|grande|большой
small|petit|pequeño|piccolo|маленький
good|bon|bueno|buono|хороший
bad|mauvais|malo|cattivo|плохой
new|nouveau|nuevo|nuovo|новый
old|vieux|viejo|vecchio|старый
hot|chaud|caliente|caldo|горячий
cold|froid|frío|freddo|холодный
beautiful|beau|bonito|bello|красивый
fast|rapide|rápido|veloce|быстрый
happy|heureux|feliz|felice|счастливый
easy|facile|fácil|facile|лёгкий`],
  phrases: ["Useful phrases", `
hello|bonjour|hola|ciao|здравствуйте
goodbye|au revoir|adiós|arrivederci|до свидания
please|s'il vous plaît|por favor|per favore|пожалуйста
thank you|merci|gracias|grazie|спасибо
yes|oui|sí|sì|да
no|non|no|no|нет
excuse me|excusez-moi|perdón|scusi|извините
good night|bonne nuit|buenas noches|buona notte|спокойной ночи
how are you?|comment ça va ?|¿cómo estás?|come stai?|как дела?
I don't understand|je ne comprends pas|no entiendo|non capisco|я не понимаю
how much is it?|c'est combien ?|¿cuánto cuesta?|quanto costa?|сколько стоит?
see you soon|à bientôt|hasta pronto|a presto|до встречи`]
};

// [{id, theme, en, fr, es, it, ru}], id = theme:index (stable while lines are only appended).
export const VOCAB = Object.entries(THEMES).flatMap(([theme, [, text]]) =>
  text.trim().split("\n").map((line, i) => {
    const words = line.split("|");
    if (words.length !== ORDER.length) throw new Error(`vocab ${theme}: ${line}`);
    return { id: `${theme}:${i}`, theme, ...Object.fromEntries(ORDER.map((lang, j) => [lang, words[j]])) };
  }));

export const VOCAB_THEMES = Object.entries(THEMES).map(([id, [label]]) => ({ id, label }));

export function vocabWords(theme) {
  if (theme === "mixed") return VOCAB;
  return VOCAB_THEMES.some((t) => t.id === theme) ? VOCAB.filter((w) => w.theme === theme) : null;
}

const CYRILLIC = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "zh", з: "z", и: "i", й: "y", к: "k",
  л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya"
};

// Latin letters for a Russian word, shown under it (a reading aid, not a standard).
export function transliterate(text) {
  return [...text].map((ch) => {
    const lower = ch.toLowerCase();
    const latin = CYRILLIC[lower];
    if (latin === undefined) return ch;
    return ch === lower ? latin : latin.charAt(0).toUpperCase() + latin.slice(1);
  }).join("");
}

// A word as the page shows it: the text, and its reading for Russian.
export const shown = (word, lang) => ({ text: word[lang], reading: lang === "ru" ? transliterate(word[lang]) : null });
