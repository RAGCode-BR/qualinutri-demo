import { beforeEach, expect, test, vi } from "vitest";
import { addressColumns, addressProblems, emptyAddress, type CustomerAddresses, type DeliveryAddress } from "../../src/domain/customers/addresses";
import { formatProblems, identificationColumns, toIdentification } from "../../src/domain/customers/identification";
import { invoiceNameFor, suggestedInvoiceName } from "../../src/domain/customers/invoiceName";
import { installMemoryStorage } from "../demo/memoryStorage";

const property = (change: Partial<DeliveryAddress>): DeliveryAddress => ({ ...emptyAddress, id: "p1", name: "", state_registration: "", invoice_name: "", is_default: false, ...change });
const customer = (deliveries: DeliveryAddress[], invoiceName: string | null = null) => ({
  legal_name: "Claudineia Fictícia", invoice_name: invoiceName, address: null,
  delivery_addresses: deliveries as unknown as never,
});

test("sugestão junta o nome do cliente e o da propriedade", () => {
  expect(suggestedInvoiceName(" Claudineia  Fictícia ", "Sítio 14 de Maio")).toBe("Claudineia Fictícia – Sítio 14 de Maio");
  expect(suggestedInvoiceName("Claudineia Fictícia", "  ")).toBe("Claudineia Fictícia");
});

test("a nota usa o nome da propriedade escolhida na venda", () => {
  const sitio = property({ id: "sitio", name: "Sítio 14 de Maio", is_default: true });
  const fazenda = property({ id: "fazenda", name: "Fazenda Água Santa", invoice_name: "Claudineia – Água Santa" });
  const row = customer([sitio, fazenda], "Claudineia – Sede");
  expect(invoiceNameFor(row, { id: "fazenda" })).toBe("Claudineia – Água Santa");
  expect(invoiceNameFor(row, { id: "sitio" })).toBe("Claudineia Fictícia – Sítio 14 de Maio");
  // Venda antiga, sem local escolhido: a entrega padrão, como a inscrição estadual.
  expect(invoiceNameFor(row, null)).toBe("Claudineia Fictícia – Sítio 14 de Maio");
  expect(invoiceNameFor(row, { id: "main" })).toBe("Claudineia – Sede");
  // Propriedade que saiu do cadastro: vale a cópia gravada na venda.
  expect(invoiceNameFor(row, { id: "antiga", name: "Chácara Velha" })).toBe("Claudineia Fictícia – Chácara Velha");
});

test("sem propriedade, sai o nome na nota do cliente ou a razão social; nunca passa de 60 caracteres", () => {
  expect(invoiceNameFor(customer([]), null)).toBe("Claudineia Fictícia");
  expect(invoiceNameFor(customer([], "Claudineia – Sítio 14 de Maio"), null)).toBe("Claudineia – Sítio 14 de Maio");
  const long = invoiceNameFor(customer([property({ name: "Fazenda com um nome muito comprido que não cabe", is_default: true })]), null);
  expect(long.length).toBeLessThanOrEqual(60);
});

test("ficha e propriedade recusam nome com mais de 60 caracteres e gravam o texto limpo", () => {
  const identification = { ...toIdentification(undefined, "2026-12-18"), invoiceName: "x".repeat(61) };
  expect(formatProblems(identification, null, "2026-12-18").map((problem) => problem.field)).toContain("invoiceName");
  expect(identificationColumns({ ...identification, invoiceName: "  Claudineia   –  Sede " }).invoice_name).toBe("Claudineia – Sede");
  expect(identificationColumns({ ...identification, invoiceName: "  " }).invoice_name).toBeNull();

  const addresses: CustomerAddresses = { main: emptyAddress, billingSameAsMain: true, billing: emptyAddress, deliveries: [property({ invoice_name: "y".repeat(61) })] };
  expect(addressProblems(addresses, null).map((problem) => problem.field)).toContain("invoice_name");
  const saved = addressColumns({ ...addresses, deliveries: [property({ invoice_name: " Claudineia  – Água Santa " })] }).delivery_addresses as Array<Record<string, unknown>>;
  expect(saved[0].invoice_name).toBe("Claudineia – Água Santa");
});

beforeEach(() => { installMemoryStorage(); vi.resetModules(); });

test("a NF-e sai com o nome da propriedade da venda", async () => {
  const { db } = await import("../../src/demo/store/db");
  const { emitInvoice } = await import("../../src/demo/erp/service");
  const tables = db.read();
  const quote = tables.quotes.find((item) => item.status === "approved" && tables.erp.ie.find((ie) => ie.customerId === item.customer_id)?.status === "ativa" && !tables.erp.invoices.some((invoice) => invoice.quoteId === item.id))!;
  db.write((current) => {
    const row = current.customers.find((item) => item.id === quote.customer_id)!;
    row.delivery_addresses = [{ id: "fazenda", name: "Fazenda Água Santa", invoice_name: null, is_default: true }];
    current.quotes.find((item) => item.id === quote.id)!.delivery_place = { id: "fazenda", name: "Fazenda Água Santa" };
  });
  const legalName = db.read().customers.find((item) => item.id === quote.customer_id)!.legal_name;
  const invoice = await emitInvoice(quote.id);
  expect(invoice.customer).toBe(`${legalName} – Fazenda Água Santa`.slice(0, 60).trim());
});
