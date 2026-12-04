import { describe, expect, it } from "vitest";
import {
  formatDispatchDate,
  withdrawalDispatchCopy,
  withdrawalDispatchLine,
  withdrawalDispatchNotice,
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

describe("withdrawal dispatch notice", () => {
  // Requested Friday 04/12 09:00 in São Paulo: forecast Friday, late Monday
  // 07/12 10:00 (13:00 UTC).
  const processing = {
    state: "PROCESSING" as const,
    createdAt: "2026-12-04T12:00:00.000Z",
  };

  it("keeps the forecast line within the deadline", () => {
    expect(
      withdrawalDispatchNotice(processing, at("2026-12-04T15:00:00Z")),
    ).toEqual({ kind: "text", text: "Previsão de envio: sexta, 04/12" });
    expect(
      withdrawalDispatchNotice(processing, at("2026-12-07T12:59:59.999Z")),
    ).toEqual({ kind: "text", text: withdrawalDispatchCopy.sentToBank });
  });

  it("offers the not-received report from the late threshold on", () => {
    expect(
      withdrawalDispatchNotice(processing, at("2026-12-07T13:00:00Z")),
    ).toEqual({ kind: "late" });
    expect(withdrawalDispatchCopy.late).toBe(
      "O banco pode já ter creditado; a confirmação às vezes atrasa.",
    );
    expect(withdrawalDispatchCopy.notReceived).toBe("Não recebi");
  });

  it("states the day the team was told, from the stored report", () => {
    expect(
      withdrawalDispatchNotice(
        {
          ...processing,
          notReceivedReport: {
            // 07/12 23:30 in São Paulo is already 08/12 in UTC.
            reportedAt: "2026-12-08T02:30:00.000Z",
            transferReference: "544417786",
          },
        },
        at("2026-12-09T13:00:00Z"),
      ),
    ).toEqual({ kind: "reported", reportedOn: "07/12" });
    expect(withdrawalDispatchCopy.reported("07/12")).toBe(
      "Avisamos nossa equipe em 07/12.",
    );
    expect(withdrawalDispatchCopy.whatsApp).toBe("Falar no WhatsApp");
  });

  it.each(["COMPLETED", "FAILED", "CANCELLED", "UNKNOWN"] as const)(
    "shows nothing once the withdrawal is %s",
    (state) => {
      expect(
        withdrawalDispatchNotice(
          { ...processing, state },
          at("2026-12-09T13:00:00Z"),
        ),
      ).toBeNull();
    },
  );
});
