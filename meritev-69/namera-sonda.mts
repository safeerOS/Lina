// NALOGA-54 (N54-3): ali koda Line prepozna koledarsko namero v anglescini (brez modela).
import { jeKoledarskaNamera } from "../src/lib/lina/koledar.ts";
for (const t of ["Remind me tomorrow at 9:00 to call the supplier.", "Add a meeting with Petra on Friday at 14:30 to my calendar.", "Remind me on Wednesday at 8:15 to pay the electricity bill.", "Opomni me jutri ob 9.00, da pokličem dobavitelja."]) console.log(jeKoledarskaNamera(t), t);
