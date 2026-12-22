import type { Language, DocumentAnalysis } from "@avanti/contracts";
export const translationNotice: Record<Language, string> = {
  it: "Il CAF chiede un'integrazione. Leggi il messaggio originale o contatta lo sportello.",
  en: "Your CAF needs more information. Read the original message or contact the desk.",
  fr: "Votre CAF demande des informations. Lisez le message original ou contactez le guichet.",
  es: "Tu CAF necesita más información. Lee el mensaje original o contacta con la ventanilla.",
  ro: "CAF are nevoie de informații. Citește mesajul original sau contactează ghișeul.",
  uk: "CAF просить додаткові дані. Прочитайте оригінал повідомлення або зверніться до вікна обслуговування.",
  ar: "يطلب CAF معلومات إضافية. اقرأ الرسالة الأصلية أو اتصل بشباك الخدمة.",
  bn: "CAF আরও তথ্য চায়। মূল বার্তাটি পড়ুন বা সেবা কাউন্টারে যোগাযোগ করুন।",
};
export function heuristicAnalysis(fileName: string, requirements: string[]): DocumentAnalysis {
  const name = fileName
    .normalize("NFD")
    .replace(/\p{M}/gu, "") // «identità» and «identita» are the same name
    .toLowerCase()
    .replace(/[_-]/g, " ");
  // The bank paper first: «certificazione ISEE banca» would otherwise read as an income
  // certificate. A case has either the single certificate or the two older items.
  const aliases: Record<string, string[]> = {
    bank_certificate: ["saldo", "giacenza", "balance", "average", "attestazione banca"],
    identity: ["identita", "identity", "passport", "passaporto"],
    tax_code: ["codice fiscale", "tessera sanitaria"],
    account_balance: ["saldo", "balance"],
    account_average: ["giacenza", "average"],
    income: ["cu ", "certificazione", "730", "redditi"],
    rent: ["affitto", "locazione"],
    property: ["catasto", "visura"],
    vehicle: ["libretto di circolazione", "libretto auto", "carta di circolazione", "veicolo"],
  };
  const bankPaper = /\b(banca|banco|bank|posta|poste|conto)\b/.test(name) && /\bisee\b/.test(name);
  const detected =
    (bankPaper && requirements.includes("bank_certificate") ? "bank_certificate" : null) ??
    requirements.find(
      (id) =>
        name.includes(id.replace(/_/g, " ")) ||
        Object.entries(aliases).some(
          ([stem, words]) => id.includes(stem) && words.some((w) => name.includes(w)),
        ),
    ) ??
    null;
  // «isee 2027» in a bank certificate's name is the DSU year, two years after its data: from the
  // name alone the data year is unknown, and a guess would raise a false «wrong year».
  const year = /\b(isee|dsu)\b/.test(name) ? null : name.match(/\b(20\d{2})\b/);
  return {
    engine: "heuristic",
    detectedRequirementId: detected,
    // Nothing was read, only the file name matched: the type is labelled for each reader from
    // the requirement id (`documentTypeLabel`), never from the id itself.
    detectedLabel: null,
    confidence: detected ? 0.45 : 0.1,
    ownerName: null,
    referenceYear: year
      ? Number(year[1]) -
        (detected === "income" && /\b(cu|730|certificazione unica|modello redditi)\b/.test(name)
          ? 1
          : 0)
      : null,
    expiresOn: null,
    legible: false,
    pagesComplete: null,
    findings: [],
  };
}
