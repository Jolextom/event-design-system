import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanEmail, emailProblem, emailWarning, suggestEmail } from "./emailCheck.ts";

test("the two real mistakes from this event are caught", () => {
    // a space inside the address
    assert.match(emailProblem("foyinsolami akinjinmi@gmail.com") || "", /spaces/);
    // gnail instead of gmail
    assert.equal(suggestEmail("destinyemaudoette@gnail.com"), "destinyemaudoette@gmail.com");
});

test("normal addresses pass", () => {
    for (const ok of [
        "jane@gmail.com",
        "jane.doe+fest@yahoo.com",
        "a_b-c@my-company.co.uk",
        "ada@unilag.edu.ng",
        "x@y.io",
        "Jane@Gmail.COM",
        "  jane@gmail.com  ",
    ]) {
        assert.equal(emailProblem(ok), null, ok);
    }
});

test("addresses that cannot work are explained", () => {
    assert.match(emailProblem("") || "", /required/);
    assert.match(emailProblem("jane.gmail.com") || "", /@/);
    assert.match(emailProblem("jane@@gmail.com") || "", /more than one/);
    assert.match(emailProblem("@gmail.com") || "", /before/);
    assert.match(emailProblem("jane@gmail") || "", /ending/);
    assert.match(emailProblem("jane@gmail,com") || "", /ending|allowed/);
    assert.match(emailProblem("jane@gmail.c") || "", /ending/);
    assert.match(emailProblem("jane@gmail.com.") || "", /look right/);
    assert.match(emailProblem("jane..doe@gmail.com") || "", /look right/);
    assert.match(emailProblem("jane@gmail..com") || "", /look right/);
});

test("common provider typos get a suggestion", () => {
    const cases: Array<[string, string]> = [
        ["a@gnail.com", "a@gmail.com"],
        ["a@gmial.com", "a@gmail.com"],
        ["a@gmai.com", "a@gmail.com"],
        ["a@gmaill.com", "a@gmail.com"],
        ["a@gmail.co", "a@gmail.com"],
        ["a@gmail.con", "a@gmail.com"],
        ["a@gmail.comm", "a@gmail.com"],
        ["a@yaho.com", "a@yahoo.com"],
        ["a@yahoo.con", "a@yahoo.com"],
        ["a@hotmial.com", "a@hotmail.com"],
        ["a@outlok.com", "a@outlook.com"],
        ["A@GNAIL.COM", "a@gmail.com"],
        ["a@mycompany.con", "a@mycompany.com"],
    ];
    for (const [input, want] of cases) assert.equal(suggestEmail(input), want, input);
});

test("correct or unusual-but-fine addresses are left alone", () => {
    for (const ok of ["a@gmail.com", "a@yahoo.com", "a@unilag.edu.ng", "a@mycompany.com", "a@abc.org", "a@live.com"]) {
        assert.equal(suggestEmail(ok), null, ok);
    }
    // an address that is broken outright gets no "did you mean"
    assert.equal(suggestEmail("not an email"), null);
});

test("cleanEmail trims and lower-cases", () => {
    assert.equal(cleanEmail("  Jane@Gmail.com "), "jane@gmail.com");
    assert.equal(cleanEmail(undefined), "");
});

test("emailWarning explains why a saved address deserves a look", () => {
    assert.equal(emailWarning("jane@gmail.com"), null);
    assert.match(emailWarning("jane@gnail.com") || "", /jane@gmail\.com/);
    assert.match(emailWarning("jane doe@gmail.com") || "", /spaces/);
});
