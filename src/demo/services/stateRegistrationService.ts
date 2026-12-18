import { sameIe, type IeSituation } from "../../domain/customers/stateRegistration";
import * as cloud from "../../services/stateRegistrationService";
import { saleRegistration } from "../erp/ie";
import { viewerName } from "../app/session";
import { refreshAfterSave } from "../cloud/registrations";
import { db, simulateLatency } from "../store/db";
import { cloudWorkspaceEnabled } from "../store/mode";
import { nowIso, requirePermission } from "./common";
import { CustomerServiceError } from "./customerService";

/** Grava o que o SINTEGRA mostrou para uma IE do cliente, com quem conferiu e quando. */
export async function saveIeSituation(customerId: string, ie: string, status: IeSituation): Promise<void> {
  requirePermission("customers.edit", CustomerServiceError);
  if (cloudWorkspaceEnabled) {
    await cloud.saveIeSituation(customerId, ie, status);
    return refreshAfterSave();
  }
  await simulateLatency(null);
  if (!saleRegistration(db.read(), customerId, null).places.some((place) => sameIe(place.ie, ie))) throw new CustomerServiceError("Esta inscrição estadual não é mais deste cliente. Abra o cadastro e confira.");
  db.write((tables) => {
    const record = { customerId, ie, status, checkedAt: nowIso(), checkedBy: viewerName() };
    const saved = tables.erp.ie.find((item) => item.customerId === customerId && sameIe(item.ie, ie));
    if (saved) Object.assign(saved, record);
    else tables.erp.ie.push(record);
  });
}
