// Round 41 (Sheriff, 2 December 2026): Terms and conditions page,
// /terms-and-conditions. The words are in data/termsAndConditions.txt,
// Sheriff's text exactly as sent. Please don't reword it; to change the
// terms, replace that file.
import LegalPage from "./LegalPage";
import termsText from "../data/termsAndConditions.txt?raw";

export default function TermsAndConditions() {
  return <LegalPage text={termsText} pageTitle="Terms and conditions" />;
}
