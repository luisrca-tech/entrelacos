import { describe, expect, it } from "vitest";
import {
  applyInputMask,
  formatBrazilPhone,
  formatCardExpiry,
  formatCardNumber,
  formatCardSecurityCode,
  formatCep,
  formatCpf,
} from "./inputMasks";

describe("formatCpf", () => {
  it.each([
    ["", ""],
    ["529", "529"],
    ["5299", "529.9"],
    ["529982", "529.982"],
    ["5299822", "529.982.2"],
    ["529982247", "529.982.247"],
    ["5299822472", "529.982.247-2"],
    ["52998224725", "529.982.247-25"],
    ["529.982.247-25999", "529.982.247-25"],
    ["abc529x982", "529.982"],
  ])("%j → %j", (input, output) => expect(formatCpf(input)).toBe(output));
});

describe("formatCep", () => {
  it.each([
    ["", ""],
    ["01310", "01310"],
    ["013101", "01310-1"],
    ["01310100", "01310-100"],
    ["01310-1009", "01310-100"],
  ])("%j → %j", (input, output) => expect(formatCep(input)).toBe(output));
});

describe("formatBrazilPhone", () => {
  it.each([
    ["", ""],
    ["1", "(1"],
    ["11", "(11"],
    ["119", "(11) 9"],
    ["119876", "(11) 9876"],
    ["1198765", "(11) 9876-5"],
    ["1132654321", "(11) 3265-4321"],
    ["11987654321", "(11) 98765-4321"],
    ["119876543219", "(11) 98765-4321"],
    ["+55 11 98765-4321", "(11) 98765-4321"],
  ])("%j → %j", (input, output) =>
    expect(formatBrazilPhone(input)).toBe(output),
  );
});

describe("formatCardNumber", () => {
  it.each([
    ["", ""],
    ["5502", "5502"],
    ["55020", "5502 0"],
    ["5502091829063404", "5502 0918 2906 3404"],
    ["4000000000000000123", "4000 0000 0000 0000 123"],
    ["40000000000000001234", "4000 0000 0000 0000 123"],
    ["378282246310005", "3782 822463 10005"],
    ["3782822463100059", "3782 822463 10005"],
  ])("%j → %j", (input, output) =>
    expect(formatCardNumber(input)).toBe(output),
  );
});

describe("formatCardExpiry", () => {
  it.each([
    ["", ""],
    ["0", "0"],
    ["1", "1"],
    ["4", "04"],
    ["08", "08"],
    ["083", "08/3"],
    ["0832", "08/32"],
    ["08/32", "08/32"],
    ["082032", "08/2032"],
    ["08/20329", "08/2032"],
    ["432", "04/32"],
  ])("%j → %j", (input, output) =>
    expect(formatCardExpiry(input)).toBe(output),
  );
});

describe("formatCardSecurityCode", () => {
  it.each([
    ["", ""],
    ["12a3", "123"],
    ["12345", "1234"],
  ])("%j → %j", (input, output) =>
    expect(formatCardSecurityCode(input)).toBe(output),
  );
});

/** The slice of an input that applyInputMask reads and writes. */
function fakeInput(value: string, caret = value.length) {
  return {
    value,
    selectionStart: caret as number | null,
    selectionEnd: caret as number | null,
    setSelectionRange(start: number, end: number) {
      this.selectionStart = start;
      this.selectionEnd = end;
    },
  };
}

describe("applyInputMask", () => {
  it("formats the value and keeps the caret at the end while typing", () => {
    const input = fakeInput("0832");
    applyInputMask(input, formatCardExpiry);
    expect(input.value).toBe("08/32");
    expect(input.selectionStart).toBe(5);
  });

  it("keeps the caret after the same digit when editing in the middle", () => {
    // "529.982.247-25" with a 9 inserted right after "529".
    const input = fakeInput("5299.982.247-25", 4);
    applyInputMask(input, formatCpf);
    expect(input.value).toBe("529.998.224-72");
    expect(input.selectionStart).toBe(5);
  });

  it("leaves an already formatted value and its caret alone", () => {
    const input = fakeInput("01310-100", 3);
    applyInputMask(input, formatCep);
    expect(input.value).toBe("01310-100");
    expect(input.selectionStart).toBe(3);
  });

  it("does not fail when the input exposes no caret", () => {
    const input = { ...fakeInput("01310100"), selectionStart: null };
    applyInputMask(input, formatCep);
    expect(input.value).toBe("01310-100");
  });
});
