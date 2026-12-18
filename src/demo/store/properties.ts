import { readDeliveries } from "../../domain/customers/addresses";
import { newId } from "./ids";
import type { DemoTables, Row } from "./types";

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase("pt-BR") === b.trim().toLocaleLowerCase("pt-BR");

/**
 * Cada local de entrega com nome vale também como propriedade nas visitas, sem cadastrar duas vezes.
 * Mesma regra de sync_customer_properties no banco: a propriedade já cadastrada com o mesmo nome é
 * aproveitada (as visitas dela continuam ligadas) e a entrega retirada do cadastro sai das listas.
 */
export function syncDeliveryProperties(tables: DemoTables, customer: Pick<Row<"customers">, "id" | "delivery_addresses">): void {
  const deliveries = readDeliveries(customer.delivery_addresses).filter((item) => item.name);
  const own = tables.customer_properties.filter((item) => item.customer_id === customer.id);
  const at = new Date().toISOString();
  for (const delivery of deliveries) {
    const values = { name: delivery.name, city: delivery.city || null, state: delivery.state || null, active: true, delivery_address_id: delivery.id };
    const saved = own.find((item) => item.delivery_address_id === delivery.id)
      ?? own.find((item) => item.active && !item.delivery_address_id && sameName(item.name, delivery.name));
    if (saved) Object.assign(saved, values);
    else {
      const id = tables.customer_properties.some((item) => item.id === delivery.id) ? newId() : delivery.id;
      const created = { ...values, id, customer_id: customer.id, notes: null, created_at: at, updated_at: at, created_by: null };
      tables.customer_properties.push(created);
      own.push(created);
    }
  }
  for (const item of own) if (item.delivery_address_id && !deliveries.some((delivery) => delivery.id === item.delivery_address_id)) item.active = false;
}
