"use client";

// Labelled select row: the shared editor Dropdown (one menu surface across
// the editor) inside a FieldRow.

import React from "react";
import FieldRow from "./FieldRow";
import Dropdown from "./Dropdown";

export default function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
}) {
  return (
    <FieldRow label={label}>
      <Dropdown
        value={value}
        options={options.map((o) => ({ value: o, label: o }))}
        onChange={onChange}
        ariaLabel={label}
        size="xs"
        className="w-32 justify-between"
      />
    </FieldRow>
  );
}
