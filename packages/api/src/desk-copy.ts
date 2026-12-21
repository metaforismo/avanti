import type { Language } from "@avanti/contracts";
import type { documents } from "@avanti/db";
import { ApiFailure } from "./security";

const added: Record<Language, string> = {
  it: "Questo documento lo ha aggiunto lo sportello: per toglierlo o spostarlo chiedi allo sportello.",
  en: "The desk added this document: ask the desk if it needs to be removed or moved.",
  fr: "C’est le guichet qui a ajouté ce document : adressez-vous au guichet pour le retirer ou le déplacer.",
  es: "Este documento lo ha añadido la ventanilla: pide a la ventanilla que lo quite o lo mueva.",
  ro: "Acest document a fost adăugat de ghișeu: cere la ghișeu să fie scos sau mutat.",
  uk: "Цей документ додало вікно обслуговування: щоб видалити або перемістити його, зверніться туди.",
  ar: "أضاف شباك الخدمة هذه الوثيقة: اطلب من الشباك حذفها أو نقلها.",
  bn: "এই নথিটি সেবা কাউন্টার যোগ করেছে: সরাতে বা বদলাতে কাউন্টারে বলুন।",
};

/** What the operator scanned from the citizen's papers is the desk's to correct. */
export function assertNotDesk(document: typeof documents.$inferSelect, language: Language) {
  if (document.uploadedByOperatorId) throw new ApiFailure("conflict", 409, added[language]);
}
