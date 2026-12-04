import { describe, expect, it } from "vitest";
import {
  formatDispatchDate,
  withdrawalDispatchCopy,
  withdrawalDispatchLine,
} from "./withdrawalDispatchCopy";

const at = (iso: string) => Date.parse(iso);

describe("withdrawal dispatch copy", () => {
  it("formats the forecast as a short weekday and dd/MM in São Paulo", () => {
    expect(formatDispatchDate("2026-12-04")).toBe("sexta, 04/12");
    expect(formatDispatchDate("2026-12-07")).toBe("segunda, 07/12");
    expect(formatDispatchDate("2027-01-05")).toBe("terça, 05/01");
  });

  it("states the cutoff from the shared constant and the forecast before confirming", () => {
    // 2026-12-03 23:55 in São Paulo: after the cutoff, so Friday 04/12.
    expect(
      withdrawalDispatchCopy.beforeConfirm(at("2026-12-04T02:55:00Z")),
    ).toBe(
      "Saques pedidos até as 15h (horário de Brasília) em dias úteis são enviados no mesmo dia. Depois disso, no próximo dia útil. Previsão de envio: sexta, 04/12.",
    );
    expect(
      withdrawalDispatchCopy.beforeConfirm(at("2026-12-04T02:55:00Z")),
    ).not.toMatch(/Pagar\.me/);
  });

  it("shows the forecast while a withdrawal is processing", () => {
    expect(
      withdrawalDispatchLine(
        { state: "PROCESSING", createdAt: "2026-12-04T02:55:00.000Z" },
        at("2026-12-04T13:00:00Z"),
      ),
    ).toBe("Previsão de envio: sexta, 04/12");
  });

  it("stops promising a date once the forecast day has passed", () => {
    const line = withdrawalDispatchLine(
      { state: "PROCESSING", createdAt: "2026-12-04T02:55:00.000Z" },
      // Saturday 05/12 at 00:30 in São Paulo (03:30 UTC).
      at("2026-12-05T03:30:00Z"),
    );
    expect(line).toBe(
      "Enviado ao banco. A confirmação pode levar até 1 dia útil.",
    );
    expect(line).not.toMatch(/\d\d\/\d\d/);
  });

  it("still forecasts on the forecast day itself, by the São Paulo date", () => {
    // 05/12 00:30 UTC is still Friday 04/12 21:30 in São Paulo.
    expect(
      withdrawalDispatchLine(
        { state: "PROCESSING", createdAt: "2026-12-04T02:55:00.000Z" },
        at("2026-12-05T00:30:00Z"),
      ),
    ).toBe("Previsão de envio: sexta, 04/12");
  });

  it.each(["COMPLETED", "FAILED", "CANCELLED"] as const)(
    "shows no forecast for a %s withdrawal",
    (state) => {
      expect(
        withdrawalDispatchLine(
          { state, createdAt: "2026-12-04T02:55:00.000Z" },
          at("2026-12-04T13:00:00Z"),
        ),
      ).toBeNull();
    },
  );

  it("shows nothing for an unreadable request time", () => {
    expect(
      withdrawalDispatchLine(
        { state: "PROCESSING", createdAt: "not a date" },
        at("2026-12-04T13:00:00Z"),
      ),
    ).toBeNull();
  });
});
