"use client";

import { InputHTMLAttributes, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  revealLabel?: string;
};

// Reveal only the value in this input. Passwords are never sent back to the
// browser after saving: the server stores one-way hashes, not readable text.
export default function PasswordInput({ revealLabel = "password", ...props }: Props) {
  const [visible, setVisible] = useState(false);
  return <div className="password-input-wrap">
    <input {...props} type={visible ? "text" : "password"} />
    <button type="button" className="password-view" aria-label={`${visible ? "Hide" : "View"} ${revealLabel}`}
      aria-pressed={visible} onClick={() => setVisible(!visible)}>
      {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
      <span>{visible ? "Hide" : "View"}</span>
    </button>
  </div>;
}
