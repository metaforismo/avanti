import {
  PRACTICE_IDS,
  type AnswerValue,
  type Language,
  type PracticeAvailability,
  type PracticeCategory,
  type PracticeId,
  type PracticeSummary,
  type Question,
} from "@avanti/contracts";
import { localize, t, type Text, type TextKey } from "./i18n";
import { renewalPending, renewalQuestion } from "./renewal";
import { buildHousehold, householdMinimum } from "./household";

/** The «Nessuno» option of a question that selects household members. */
export const NOBODY = "none";
export const CATALOG_VERSION = "2027-preparation.2";
export type Answers = Record<string, AnswerValue>;

/**
 * What every new case starts with. The version stays with the case: a dossier opened before
 * keeps the items it was born with (documents and reviews are tied to their ids), so a change in
 * the catalogue never leaves a paper without its item. Cases without a version are
 * `2027-preparation.1`.
 */
export function newCaseAnswers(practiceYear?: number): Answers {
  return {
    catalog_version: CATALOG_VERSION,
    ...(practiceYear === undefined ? {} : { practice_year: practiceYear }),
  };
}

/** Since `2027-preparation.2` each account asks for one certificate, not balance and average. */
export const hasAccountCertificate = (answers: Answers) =>
  typeof answers.catalog_version === "string";
export type QuestionDefinition = { question: Question; dependsOn: string[] };
export type PracticeDefinition = {
  id: PracticeId;
  category: PracticeCategory;
  availability: PracticeAvailability;
  name: TextKey;
  description: TextKey;
  referenceYear: number | null;
  declarationYear: number | null;
  estimatedMinutes: number;
};

export const catalog: Record<PracticeId, PracticeDefinition> = {
  isee_ordinario: {
    id: "isee_ordinario",
    category: "assistenza",
    availability: "available",
    name: "isee",
    description: "iseeDescription",
    referenceYear: 2025,
    declarationYear: 2027,
    estimatedMinutes: 15,
  },
  isee_universitario: {
    id: "isee_universitario",
    category: "assistenza",
    availability: "coming_soon",
    name: "universityName",
    description: "universityDescription",
    referenceYear: 2025,
    declarationYear: 2027,
    estimatedMinutes: 20,
  },
  assegno_unico: {
    id: "assegno_unico",
    category: "assistenza",
    availability: "beta",
    name: "auu",
    description: "auuDescription",
    referenceYear: null,
    declarationYear: null,
    estimatedMinutes: 8,
  },
  modello_730: {
    id: "modello_730",
    category: "fiscale",
    availability: "beta",
    name: "tax",
    description: "taxDescription",
    referenceYear: 2026,
    declarationYear: 2027,
    estimatedMinutes: 12,
  },
  permesso_soggiorno: {
    id: "permesso_soggiorno",
    category: "immigrazione",
    availability: "beta",
    name: "permit",
    description: "permitDescription",
    referenceYear: null,
    declarationYear: null,
    estimatedMinutes: 10,
  },
  red: {
    id: "red",
    category: "previdenza",
    availability: "coming_soon",
    name: "red",
    description: "soon",
    referenceYear: null,
    declarationYear: null,
    estimatedMinutes: 10,
  },
  successione_semplice: {
    id: "successione_semplice",
    category: "successioni",
    availability: "coming_soon",
    name: "succession",
    description: "soon",
    referenceYear: null,
    declarationYear: null,
    estimatedMinutes: 20,
  },
  cittadinanza: {
    id: "cittadinanza",
    category: "immigrazione",
    availability: "coming_soon",
    name: "citizenship",
    description: "soon",
    referenceYear: null,
    declarationYear: null,
    estimatedMinutes: 20,
  },
  naspi: {
    id: "naspi",
    category: "previdenza",
    availability: "coming_soon",
    name: "naspi",
    description: "soon",
    referenceYear: null,
    declarationYear: null,
    estimatedMinutes: 10,
  },
};

/** Year assumed when the answers carry no `practice_year`. */
export const DEFAULT_PRACTICE_YEAR = 2027;
export function practiceYear(answers: Answers): number {
  return typeof answers.practice_year === "number" ? answers.practice_year : DEFAULT_PRACTICE_YEAR;
}

export function referenceYearFor(id: PracticeId, answers: Answers): number | null {
  const base = catalog[id].referenceYear;
  return base === null ? null : base + practiceYear(answers) - 2027;
}

export function getPractice(
  id: PracticeId,
  language: Language,
  answers: Answers = {},
): PracticeSummary {
  const definition = catalog[id];
  return {
    id,
    category: definition.category,
    availability: definition.availability,
    name: t(language, definition.name),
    description: t(language, definition.description, {
      year: referenceYearFor(id, answers) ?? "",
      practiceYear: practiceYear(answers),
    }),
    referenceYear: referenceYearFor(id, answers),
    estimatedMinutes: definition.estimatedMinutes,
  };
}
export function listPractices(language: Language): PracticeSummary[] {
  return PRACTICE_IDS.map((id) => getPractice(id, language));
}

const extraPrompts = {
  household_exceptions: [
    "Il tuo coniuge o un figlio adulto vive altrove?",
    "Does your spouse or an adult child live elsewhere?",
    "Votre conjoint ou un enfant adulte vit-il ailleurs ?",
    "¿Tu cónyuge o un hijo adulto vive en otro lugar?",
    "Soțul, soția sau un copil adult locuiește separat?",
    "Ваш чоловік, дружина або доросла дитина живе окремо?",
    "هل يعيش زوجك أو زوجتك أو ابن بالغ في مكان آخر؟",
    "আপনার স্বামী, স্ত্রী বা প্রাপ্তবয়স্ক সন্তান অন্যত্র থাকেন?",
  ],
  household_help: [
    "Indica anche i figli adulti a tuo carico fiscale. Il CAF verifica chi fa parte del nucleo familiare ISEE.",
    "Include adult children who depend on you for tax purposes. The CAF checks the ISEE household.",
    "Indiquez aussi les enfants adultes à votre charge fiscale. Le CAF vérifie le foyer ISEE.",
    "Incluye hijos adultos a tu cargo fiscal. El CAF revisa la unidad familiar ISEE.",
    "Include copiii adulți în întreținere fiscală. CAF verifică nucleul familial ISEE.",
    "Вкажіть дорослих дітей на Вашому податковому утриманні. CAF перевірить склад сім’ї ISEE.",
    "اذكر الأبناء البالغين المعالين ضريبيًا. يتحقق CAF من أسرة ISEE.",
    "করের হিসাবে নির্ভরশীল প্রাপ্তবয়স্ক সন্তানও জানান। CAF ISEE পরিবার যাচাই করবে।",
  ],
  income_present: [
    "{name} aveva redditi o aiuti economici nel {year}?",
    "Did {name} have income or benefits in {year}?",
    "{name} avait-il des revenus ou aides en {year} ?",
    "¿{name} tuvo ingresos o ayudas en {year}?",
    "{name} a avut venituri sau ajutoare în {year}?",
    "Чи мав/мала {name} доходи чи виплати у {year} році?",
    "هل كان لدى {name} دخل أو مساعدات في {year}؟",
    "{name}-এর {year} সালে আয় বা ভাতা ছিল?",
  ],
  income_help: [
    "Se non aveva redditi, rispondi No. Se hai dubbi, chiedi al CAF.",
    "If there was no income, answer No. Ask the CAF if you are unsure.",
    "Sans revenus, répondez Non. En cas de doute, demandez au CAF.",
    "Si no tuvo ingresos, responde No. Si tienes dudas, consulta al CAF.",
    "Fără venituri, răspunde Nu. Dacă ai dubii, întreabă CAF.",
    "Якщо доходів не було, відповідайте Ні. Якщо не впевнені, запитайте CAF.",
    "إن لم يوجد دخل، أجب لا. إن لم تكن متأكدًا، اسأل CAF.",
    "আয় না থাকলে না বলুন। সন্দেহ হলে CAF-এ জিজ্ঞাসা করুন।",
  ],
  income_members: [
    "Chi aveva redditi o aiuti economici nel {year}?",
    "Who had income or benefits in {year}?",
    "Qui avait des revenus ou des aides en {year} ?",
    "¿Quién tuvo ingresos o ayudas en {year}?",
    "Cine a avut venituri sau ajutoare în {year}?",
    "Хто мав доходи чи виплати у {year} році?",
    "من كان لديه دخل أو مساعدات في {year}؟",
    "{year}-এ কার আয় বা ভাতা ছিল?",
  ],
  income_members_help: [
    "Lavoro, pensione, disoccupazione, assegni o altri aiuti. Se hai dubbi, chiedi al CAF.",
    "Work, pension, unemployment, allowances or other support. Ask the CAF if you are unsure.",
    "Travail, retraite, chômage, allocations ou autres aides. En cas de doute, demandez au CAF.",
    "Trabajo, pensión, desempleo, prestaciones u otras ayudas. Si tienes dudas, consulta al CAF.",
    "Muncă, pensie, șomaj, alocații sau alte ajutoare. Dacă ai dubii, întreabă CAF.",
    "Робота, пенсія, безробіття, допомоги чи інші виплати. Якщо не впевнені, запитайте CAF.",
    "عمل أو معاش أو بطالة أو إعانات أو مساعدات أخرى. إن لم تكن متأكدًا، اسأل CAF.",
    "চাকরি, পেনশন, বেকার ভাতা, অন্য ভাতা বা সহায়তা। সন্দেহ হলে CAF-এ জিজ্ঞাসা করুন।",
  ],
  nobody: ["Nessuno", "No one", "Personne", "Nadie", "Nimeni", "Ніхто", "لا أحد", "কেউ না"],
  account_type: [
    "Rapporto {index}: che tipo è?",
    "Account {index}: what type is it?",
    "Compte {index} : de quel type ?",
    "Cuenta {index}: ¿qué tipo es?",
    "Contul {index}: ce tip este?",
    "Рахунок {index}: який тип?",
    "الحساب {index}: ما نوعه؟",
    "হিসাব {index}: কী ধরনের?",
  ],
  deposit: [
    "Conto, libretto o carta con IBAN",
    "Account, savings book or card with IBAN",
    "Compte, livret ou carte avec IBAN",
    "Cuenta, libreta o tarjeta con IBAN",
    "Cont, carnet de economii sau card cu IBAN",
    "Рахунок, ощадна книжка чи картка з IBAN",
    "حساب أو دفتر توفير أو بطاقة مع IBAN",
    "হিসাব, সঞ্চয় বই বা IBAN-সহ কার্ড",
  ],
  investment: [
    "Titoli, fondi, assicurazioni o altri investimenti",
    "Bonds, funds, insurance or other investments",
    "Titres, fonds, assurances ou autres placements",
    "Títulos, fondos, seguros u otras inversiones",
    "Titluri, fonduri, asigurări sau alte investiții",
    "Облігації, фонди, страхування чи інші інвестиції",
    "سندات أو صناديق أو تأمين أو استثمارات أخرى",
    "বন্ড, ফান্ড, বীমা বা অন্য বিনিয়োগ",
  ],
  other: [
    "Altro / non so",
    "Other / I don't know",
    "Autre / je ne sais pas",
    "Otro / no sé",
    "Altul / nu știu",
    "Інше / не знаю",
    "غير ذلك / لا أعرف",
    "অন্য / জানি না",
  ],
  selectMembers: [
    "Quali persone? Seleziona tutte quelle interessate.",
    "Which people? Select everyone concerned.",
    "Quelles personnes ? Sélectionnez toutes les personnes concernées.",
    "¿Qué personas? Selecciona todas las afectadas.",
    "Care persoane? Selectează toate persoanele implicate.",
    "Які люди? Виберіть усіх, кого це стосується.",
    "أي أشخاص؟ اختر جميع المعنيين.",
    "কারা? সংশ্লিষ্ট সবাইকে বেছে নিন।",
  ],
  excluded: [
    "Il tuo nucleo familiare ha titoli di Stato italiani, buoni fruttiferi postali o libretti postali?",
    "Do you have Italian state bonds or postal savings (buoni fruttiferi postali / libretti postali)?",
    "Avez-vous des titres d’État italiens ou une épargne postale (buoni fruttiferi postali / libretti postali) ?",
    "¿Tu unidad familiar tiene deuda pública italiana o ahorro postal (buoni fruttiferi postali / libretti postali)?",
    "Nucleul tău familial are titluri de stat italiene sau economii poștale (buoni fruttiferi postali / libretti postali)?",
    "Чи маєте італійські державні облігації чи поштові заощадження (buoni fruttiferi postali / libretti postali)?",
    "هل للأسرة سندات حكومية إيطالية أو مدخرات بريدية (buoni fruttiferi postali / libretti postali)؟",
    "ইতালির সরকারি বন্ড বা ডাক সঞ্চয় (buoni fruttiferi postali / libretti postali) আছে?",
  ],
  existing: [
    "Hai già una domanda di Assegno unico accolta dall’INPS?",
    "Has INPS already accepted your child allowance application?",
    "L’INPS a-t-il déjà accepté votre demande d’Assegno unico ?",
    "¿INPS ya ha aceptado tu solicitud de Assegno unico?",
    "INPS ți-a acceptat deja cererea de Assegno unico?",
    "INPS уже схвалив Вашу заяву на Assegno unico?",
    "هل وافق INPS سابقًا على طلب Assegno unico؟",
    "INPS ইতিমধ্যে আপনার Assegno unico আবেদন মঞ্জুর করেছে?",
  ],
  isee: [
    "Hai un ISEE valido? Non è obbligatorio per chiedere l’Assegno unico.",
    "Do you have a valid ISEE? You can request child allowance without it.",
    "Avez-vous un ISEE valide ? Il n’est pas obligatoire pour l’Assegno unico.",
    "¿Tienes un ISEE válido? No es obligatorio para pedir Assegno unico.",
    "Ai un ISEE valid? Nu este obligatoriu pentru Assegno unico.",
    "Чи маєте чинний ISEE? Він не обов’язковий для Assegno unico.",
    "هل لديك ISEE ساري؟ ليس إلزاميًا لطلب Assegno unico.",
    "আপনার বৈধ ISEE আছে? Assegno unico চাইতে এটি বাধ্যতামূলক নয়।",
  ],
  // Istruzioni DSU 2026, parte 5: job loss, suspension or reduced work, benefits that stopped, or
  // a large drop. The thresholds stay with the operator: they can change every year.
  recent_income_drop: [
    "Negli ultimi mesi qualcuno ha perso il lavoro o guadagna molto meno?",
    "In the last few months, has anyone lost their job or started earning much less?",
    "Ces derniers mois, quelqu’un a-t-il perdu son travail ou gagne-t-il beaucoup moins ?",
    "En los últimos meses, ¿alguien ha perdido el trabajo o gana mucho menos?",
    "În ultimele luni, cineva și-a pierdut locul de muncă sau câștigă mult mai puțin?",
    "Чи хтось останніми місяцями втратив роботу або став заробляти набагато менше?",
    "هل فقد أحد عمله في الأشهر الأخيرة أو أصبح دخله أقل بكثير؟",
    "গত কয়েক মাসে কেউ কি চাকরি হারিয়েছেন বা অনেক কম আয় করছেন?",
  ],
  recent_income_help: [
    "Conta anche un aiuto che si è interrotto. I documenti da preparare non cambiano: serve allo sportello.",
    "Benefits that stopped count too. The documents to prepare stay the same: this is for the desk.",
    "Une aide interrompue compte aussi. Les documents à préparer ne changent pas : c’est pour le guichet.",
    "También cuenta una ayuda que se ha interrumpido. Los documentos no cambian: es para la ventanilla.",
    "Contează și un ajutor care s-a oprit. Documentele de pregătit rămân aceleași: este pentru ghișeu.",
    "Допомога, яку припинили виплачувати, теж враховується. Документи не змінюються: це для відділення.",
    "تُحسب أيضًا مساعدة توقفت. لا تتغير الوثائق المطلوبة: هذه المعلومة للشباك.",
    "বন্ধ হয়ে যাওয়া সহায়তাও ধরুন। নথির তালিকা বদলায় না: তথ্যটি কাউন্টারের জন্য।",
  ],
  children: [
    "Ci sono figli di 18–20 anni, con disabilità o con affidamento particolare?",
    "Are there children aged 18–20, with a disability or with special custody arrangements?",
    "Y a-t-il des enfants de 18 à 20 ans, avec un handicap ou une garde particulière ?",
    "¿Hay hijos de 18–20 años, con discapacidad o custodia especial?",
    "Sunt copii de 18–20 ani, cu dizabilitate sau custodie specială?",
    "Чи є діти 18–20 років, з інвалідністю або особливими умовами опіки?",
    "هل يوجد أبناء بعمر 18–20 سنة أو ذوو إعاقة أو بترتيب حضانة خاص؟",
    "১৮–২০ বছরের সন্তান, প্রতিবন্ধী সন্তান বা বিশেষ অভিভাবকত্ব আছে?",
  ],
  tax_expenses: [
    "Hai spese {year} da portare al CAF (sanità, scuola, affitto, mutuo o altre)?",
    "Do you have expenses for {year} to show the CAF (health, school, rent, mortgage or other)?",
    "Avez-vous des dépenses {year} pour le CAF (santé, école, loyer, prêt ou autres) ?",
    "¿Tienes gastos de {year} para el CAF (salud, escuela, alquiler, hipoteca u otros)?",
    "Ai cheltuieli din {year} pentru CAF (sănătate, școală, chirie, credit sau altele)?",
    "Чи маєте витрати за {year} рік для CAF (здоров’я, школа, оренда, кредит тощо)?",
    "هل لديك مصاريف {year} لعرضها على CAF (صحة أو مدرسة أو إيجار أو قرض أو غيرها)؟",
    "CAF-কে দেখানোর {year}-এর খরচ আছে (স্বাস্থ্য, স্কুল, ভাড়া, ঋণ বা অন্য)?",
  ],
  tax_foreign: [
    "Nel {year} avevi redditi o beni all’estero? Il CAF verifica anche la scelta del modello.",
    "Did you have income or assets abroad in {year}? The CAF also checks which tax form applies.",
    "Aviez-vous des revenus ou biens à l’étranger en {year} ? Le CAF vérifie aussi le formulaire adapté.",
    "¿En {year} tenías ingresos o bienes en el extranjero? El CAF revisa también el formulario adecuado.",
    "În {year} aveai venituri sau bunuri în străinătate? CAF verifică și formularul potrivit.",
    "Чи мали Ви доходи чи майно за кордоном у {year} році? CAF також перевірить потрібну форму.",
    "هل كان لديك دخل أو ممتلكات خارج إيطاليا في {year}؟ يتحقق CAF أيضًا من النموذج المناسب.",
    "{year}-এ বিদেশে আয় বা সম্পদ ছিল? CAF সঠিক কর ফর্মও যাচাই করবে।",
  ],
  permit_action: [
    "È il primo rilascio o il rinnovo del permesso?",
    "Is this your first permit or a renewal?",
    "Est-ce votre premier titre ou un renouvellement ?",
    "¿Es el primer permiso o una renovación?",
    "Este primul permis sau o reînnoire?",
    "Це перший дозвіл чи поновлення?",
    "هل هذا أول تصريح أم تجديد؟",
    "প্রথম অনুমতি নাকি নবায়ন?",
  ],
  renewal: [
    "Rinnovo",
    "Renewal",
    "Renouvellement",
    "Renovación",
    "Reînnoire",
    "Поновлення",
    "تجديد",
    "নবায়ন",
  ],
  first: [
    "Primo rilascio",
    "First permit",
    "Premier titre",
    "Primer permiso",
    "Primul permis",
    "Перший дозвіл",
    "أول تصريح",
    "প্রথম অনুমতি",
  ],
  permit_reason: [
    "Per quale motivo chiedi il permesso?",
    "Why are you applying for the permit?",
    "Pour quel motif demandez-vous le titre ?",
    "¿Por qué motivo pides el permiso?",
    "Pentru ce motiv ceri permisul?",
    "З якої причини подаєте на дозвіл?",
    "لأي سبب تطلب التصريح؟",
    "কোন কারণে অনুমতি চাইছেন?",
  ],
  work: ["Lavoro", "Work", "Travail", "Trabajo", "Muncă", "Робота", "العمل", "কাজ"],
  study: ["Studio", "Study", "Études", "Estudios", "Studii", "Навчання", "الدراسة", "পড়াশোনা"],
  family: ["Famiglia", "Family", "Famille", "Familia", "Familie", "Сім’я", "الأسرة", "পরিবার"],
} as const satisfies Record<string, Text>;

const assetPrompts = {
  property: [
    "Come riconosci l’immobile {index}?",
    "How do you identify property {index}?",
    "Comment reconnaître le bien {index} ?",
    "¿Cómo identificas el inmueble {index}?",
    "Cum identifici imobilul {index}?",
    "Як розпізнати нерухомість {index}?",
    "كيف تميز العقار {index}؟",
    "সম্পত্তি {index} কীভাবে চেনেন?",
  ],
  propertyHelp: [
    "Comune o breve descrizione. Qui non serve l’indirizzo completo.",
    "Town or short description. No full address is needed here.",
    "Commune ou brève description. Pas besoin d’adresse complète ici.",
    "Municipio o descripción breve. No hace falta la dirección completa aquí.",
    "Localitate sau descriere scurtă. Nu este necesară adresa completă aici.",
    "Місто або короткий опис. Повна адреса тут не потрібна.",
    "المدينة أو وصف قصير. لا نحتاج العنوان الكامل هنا.",
    "শহর বা ছোট বর্ণনা। এখানে পুরো ঠিকানা দরকার নেই।",
  ],
  vehicle: [
    "Quale veicolo è il numero {index}?",
    "Which vehicle is number {index}?",
    "Quel est le véhicule {index} ?",
    "¿Cuál es el vehículo {index}?",
    "Care este vehiculul {index}?",
    "Який це транспорт {index}?",
    "ما المركبة رقم {index}؟",
    "কোনটি গাড়ি {index}?",
  ],
  vehicleHelp: [
    "Marca o modello. Qui non serve la targa.",
    "Make or model. No plate number is needed here.",
    "Marque ou modèle. Pas besoin de plaque ici.",
    "Marca o modelo. No hace falta matrícula aquí.",
    "Marcă sau model. Nu este necesar numărul aici.",
    "Марка або модель. Номер тут не потрібний.",
    "الماركة أو الطراز. لا نحتاج رقم اللوحة هنا.",
    "ব্র্যান্ড বা মডেল। এখানে নম্বর দরকার নেই।",
  ],
} as const satisfies Record<string, Text>;

const selectionPrompts: Record<string, Text> = {
  self_employed: [
    "Chi aveva un’attività in proprio nel {year}?",
    "Who ran a business or worked for themselves in {year}?",
    "Qui avait une entreprise ou travaillait à son compte en {year} ?",
    "¿Quién tenía un negocio o trabajaba por cuenta propia en {year}?",
    "Cine avea o firmă sau lucra pe cont propriu în {year}?",
    "Хто мав бізнес або працював самостійно у {year} році?",
    "من كان لديه عمل تجاري أو عمل مستقل في {year}؟",
    "{year}-এ কার ব্যবসা বা নিজস্ব কাজ ছিল?",
  ],
  disability: [
    "Chi ha una disabilità?",
    "Who has a disability?",
    "Qui a un handicap ?",
    "¿Quién tiene una discapacidad?",
    "Cine are o dizabilitate?",
    "Хто має інвалідність?",
    "من لديه إعاقة؟",
    "কার প্রতিবন্ধিতা আছে?",
  ],
  foreign_income: [
    "Chi aveva redditi dall’estero nel {year}?",
    "Who had income from abroad in {year}?",
    "Qui avait des revenus de l’étranger en {year} ?",
    "¿Quién tuvo ingresos del extranjero en {year}?",
    "Cine avea venituri din străinătate în {year}?",
    "Хто мав доходи з-за кордону у {year} році?",
    "من كان لديه دخل من الخارج في {year}؟",
    "{year}-এ কার বিদেশ থেকে আয় ছিল?",
  ],
  maintenance: [
    "Chi riceveva o pagava il mantenimento nel {year}?",
    "Who received or paid family support in {year}?",
    "Qui recevait ou payait une pension familiale en {year} ?",
    "¿Quién recibió o pagó manutención en {year}?",
    "Cine primea sau plătea întreținere în {year}?",
    "Хто отримував чи сплачував аліменти у {year} році?",
    "من تلقّى أو دفع النفقة في {year}؟",
    "{year}-এ কে ভরণপোষণের টাকা পেয়েছেন বা দিয়েছেন?",
  ],
  exempt_income: [
    "Chi aveva redditi senza CU o dichiarazione nel {year}?",
    "Who had income without CU or a tax return in {year}?",
    "Qui avait des revenus sans CU ni déclaration en {year} ?",
    "¿Quién tuvo ingresos sin CU ni declaración en {year}?",
    "Cine avea venituri fără CU sau declarație în {year}?",
    "Хто мав доходи без CU чи декларації у {year} році?",
    "من كان لديه دخل دون CU أو إقرار في {year}؟",
    "{year}-এ কার CU বা কর রিটার্ন ছাড়া আয় ছিল?",
  ],
};

export function questionDefinitions(
  practiceId: PracticeId,
  answers: Answers,
  language: Language,
): QuestionDefinition[] {
  if (catalog[practiceId].availability === "coming_soon") return [];
  const definitions: QuestionDefinition[] = [];
  const people = buildHousehold(answers);
  const memberOptions = people.map((member) => ({
    value: member.id,
    label: [member.firstName, member.lastName].filter(Boolean).join(" "),
  }));
  function add(
    id: string,
    kind: Question["kind"],
    prompt: string,
    section: TextKey = "particular",
    required = true,
    dependsOn: string[] = [],
    extra: Partial<Question> = {},
  ) {
    definitions.push({
      question: { id, kind, prompt, required, section: t(language, section), ...extra },
      dependsOn,
    });
  }
  function named(
    id: TextKey,
    kind: Question["kind"],
    section: TextKey,
    extra: Partial<Question> = {},
  ) {
    add(
      id,
      kind,
      t(language, id, { year: referenceYearFor(practiceId, answers) ?? "" }),
      section,
      true,
      [],
      extra,
    );
  }
  function selectMembers(id: string, parent: string) {
    if (answers[parent] === true)
      add(
        id,
        "multi_choice",
        localize(language, selectionPrompts[parent]!, {
          year: referenceYearFor(practiceId, answers) ?? "",
        }),
        "particular",
        true,
        [parent, "members"],
        { options: memberOptions, min: 1, help: localize(language, extraPrompts.selectMembers) },
      );
  }
  if (practiceId === "isee_ordinario" || practiceId === "assegno_unico")
    named("household_count", "number", "household", { min: householdMinimum(answers), max: 20 });
  add(
    "members",
    "members",
    t(language, "members"),
    "household",
    true,
    practiceId === "permesso_soggiorno" || practiceId === "modello_730" ? [] : ["household_count"],
    { help: t(language, "membersHelp"), min: 1, max: 20 },
  );
  if (practiceId === "isee_ordinario") {
    add(
      "household_exceptions",
      "yes_no",
      localize(language, extraPrompts.household_exceptions),
      "household",
      true,
      [],
      { help: localize(language, extraPrompts.household_help) },
    );
    // One question for the whole household. Each person's answer is still stored as
    // `income_present_<id>` (checklist and DSU sheet read it), and a case opened before keeps its
    // per-person questions, as does a person added after the household answered.
    const grouped =
      people.length > 1 &&
      (Object.hasOwn(answers, "income_members") ||
        !people.some((member) => Object.hasOwn(answers, `income_present_${member.id}`)));
    if (grouped)
      add(
        "income_members",
        "multi_choice",
        localize(language, extraPrompts.income_members, {
          year: referenceYearFor(practiceId, answers) ?? "",
        }),
        "incomeGroup",
        true,
        ["members"],
        {
          options: [
            ...memberOptions,
            { value: NOBODY, label: localize(language, extraPrompts.nobody) },
          ],
          min: 1,
          help: localize(language, extraPrompts.income_members_help),
        },
      );
    for (const member of people) {
      if (
        grouped &&
        (!Object.hasOwn(answers, "income_members") ||
          Object.hasOwn(answers, `income_present_${member.id}`))
      )
        continue;
      add(
        `income_present_${member.id}`,
        "yes_no",
        localize(language, extraPrompts.income_present, {
          year: referenceYearFor(practiceId, answers) ?? "",
          name: [member.firstName, member.lastName].filter(Boolean).join(" "),
        }),
        "incomeGroup",
        true,
        ["members"],
        { help: localize(language, extraPrompts.income_help) },
      );
    }
    named("housing", "single_choice", "home", {
      options: ["rent", "owned", "hosted"].map((value) => ({
        value,
        label: t(language, value as "rent" | "owned" | "hosted"),
      })),
    });
    named("accounts_count", "number", "assets", { min: 0, max: 50 });
    for (let index = 0; index < boundedCount(answers.accounts_count); index++) {
      const variables = { index: index + 1 };
      // The name first: a Postepay or a savings book needs no question about its type.
      add(
        `account_bank_${index}`,
        "text",
        t(language, "account_bank", variables),
        "assets",
        false,
        ["accounts_count"],
        { max: 120 },
      );
      add(
        `account_type_${index}`,
        "single_choice",
        localize(language, extraPrompts.account_type, variables),
        "assets",
        true,
        ["accounts_count"],
        {
          options: ["deposit", "investment", "other"].map((value) => ({
            value,
            label: localize(language, extraPrompts[value as "deposit" | "investment" | "other"]),
          })),
        },
      );
      add(
        `account_owner_${index}`,
        "single_choice",
        t(language, "owner", {
          label: [t(language, "accountKind"), answers[`account_bank_${index}`] || index + 1].join(
            " ",
          ),
        }),
        "assets",
        true,
        ["accounts_count", "members"],
        { options: [...memberOptions, { value: "joint", label: t(language, "joint") }] },
      );
    }
    if (boundedCount(answers.accounts_count) > 0)
      add("excluded_savings", "yes_no", localize(language, extraPrompts.excluded), "assets", true, [
        "accounts_count",
      ]);
    named("properties_count", "number", "assets", { min: 0, max: 50 });
    for (let index = 0; index < boundedCount(answers.properties_count); index++) {
      // A new optional description must not reopen an already completed interview.
      if (
        !Object.hasOwn(answers, `property_owner_${index}`) ||
        Object.hasOwn(answers, `property_label_${index}`)
      )
        add(
          `property_label_${index}`,
          "text",
          localize(language, assetPrompts.property, { index: index + 1 }),
          "assets",
          false,
          ["properties_count"],
          { max: 120, help: localize(language, assetPrompts.propertyHelp) },
        );
      add(
        `property_owner_${index}`,
        "single_choice",
        t(language, "owner", {
          label: [
            t(language, "propertyKind"),
            answers[`property_label_${index}`] || index + 1,
          ].join(" "),
        }),
        "assets",
        true,
        ["properties_count", "members"],
        { options: [...memberOptions, { value: "joint", label: t(language, "joint") }] },
      );
      add(
        `property_mortgage_${index}`,
        "yes_no",
        t(language, "property_mortgage", {
          index: index + 1,
          year: referenceYearFor(practiceId, answers) ?? "",
        }),
        "assets",
        true,
        ["properties_count"],
      );
    }
    named("vehicles_count", "number", "assets", { min: 0, max: 50 });
    for (let index = 0; index < boundedCount(answers.vehicles_count); index++) {
      if (
        !Object.hasOwn(answers, `vehicle_owner_${index}`) ||
        Object.hasOwn(answers, `vehicle_label_${index}`)
      )
        add(
          `vehicle_label_${index}`,
          "text",
          localize(language, assetPrompts.vehicle, { index: index + 1 }),
          "assets",
          false,
          ["vehicles_count"],
          { max: 120, help: localize(language, assetPrompts.vehicleHelp) },
        );
      add(
        `vehicle_owner_${index}`,
        "single_choice",
        t(language, "owner", {
          label: [t(language, "vehicleKind"), answers[`vehicle_label_${index}`] || index + 1].join(
            " ",
          ),
        }),
        "assets",
        true,
        ["vehicles_count", "members"],
        { options: memberOptions },
      );
    }
    named("disability", "yes_no", "particular");
    selectMembers("disability_members", "disability");
    // Only a child can have a parent living elsewhere: a person alone or a couple is not asked.
    const roles = people.map((member) => member.role);
    if (
      Object.hasOwn(answers, "nonresident_parent") ||
      !roles.length ||
      roles.some((role) => role !== "richiedente" && role !== "coniuge")
    )
      named("nonresident_parent", "yes_no", "household");
    named("university", "yes_no", "particular");
    named("self_employed", "yes_no", "incomeGroup");
    selectMembers("self_employed_members", "self_employed");
    named("foreign_income", "yes_no", "incomeGroup");
    selectMembers("foreign_income_members", "foreign_income");
    named("foreign_assets", "yes_no", "assets");
    named("maintenance", "yes_no", "incomeGroup");
    selectMembers("maintenance_members", "maintenance");
    named("exempt_income", "yes_no", "incomeGroup");
    selectMembers("exempt_income_members", "exempt_income");
    // Not asked to a case opened before: it would reopen an interview already completed.
    if (hasAccountCertificate(answers))
      add(
        "recent_income_drop",
        "yes_no",
        localize(language, extraPrompts.recent_income_drop),
        "incomeGroup",
        true,
        [],
        { help: localize(language, extraPrompts.recent_income_help) },
      );
  } else if (practiceId === "assegno_unico") {
    add("auu_existing", "yes_no", localize(language, extraPrompts.existing));
    add("has_isee", "yes_no", localize(language, extraPrompts.isee), "incomeGroup", false);
    add("child_special", "yes_no", localize(language, extraPrompts.children));
  } else if (practiceId === "modello_730") {
    add(
      "tax_expenses",
      "yes_no",
      localize(language, extraPrompts.tax_expenses, {
        year: referenceYearFor(practiceId, answers) ?? "",
      }),
      "incomeGroup",
      false,
    );
    add(
      "tax_foreign",
      "yes_no",
      localize(language, extraPrompts.tax_foreign, {
        year: referenceYearFor(practiceId, answers) ?? "",
      }),
      "incomeGroup",
    );
  } else if (practiceId === "permesso_soggiorno") {
    add(
      "permit_action",
      "single_choice",
      localize(language, extraPrompts.permit_action),
      "particular",
      true,
      [],
      {
        options: ["renewal", "first"].map((value) => ({
          value,
          label: localize(language, extraPrompts[value as "renewal" | "first"]),
        })),
      },
    );
    add(
      "permit_reason",
      "single_choice",
      localize(language, extraPrompts.permit_reason),
      "particular",
      true,
      [],
      {
        options: ["work", "study", "family", "other"].map((value) => ({
          value,
          label: localize(language, extraPrompts[value as "work" | "study" | "family" | "other"]),
        })),
      },
    );
  }
  return definitions;
}

export function boundedCount(value: AnswerValue | undefined): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? Math.min(value, 50)
    : 0;
}
export function getQuestions(
  practiceId: PracticeId,
  answers: Answers,
  language: Language,
): Question[] {
  if (practiceId === "isee_ordinario" && renewalPending(answers))
    return [renewalQuestion(language)];
  return questionDefinitions(practiceId, answers, language).map(({ question }) => question);
}
