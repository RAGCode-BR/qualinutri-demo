import type { ReactNode } from "react";

export type ControlProps = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };

type FormFieldProps = {
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  /** Link ou anotação ao lado do nome do campo. */
  action?: ReactNode;
  required?: boolean;
  className?: string;
  children: (props: ControlProps) => ReactNode;
};

/** Campo do cadastro: nome, controle e, embaixo, o erro ou a dica. */
export function FormField({ id, label, error, hint, action, required, className, children }: FormFieldProps) {
  const describedBy = error || hint ? `${id}-hint` : undefined;
  return (
    <div className={`field${className ? ` ${className}` : ""}`}>
      <div className="field-label-row"><label htmlFor={id}>{label}{required && <span className="required-mark" aria-hidden="true"> *</span>}</label>{action}</div>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {error ? <p className="field-error" id={describedBy} role="alert">{error}</p> : hint ? <p className="field-hint" id={describedBy}>{hint}</p> : null}
    </div>
  );
}
