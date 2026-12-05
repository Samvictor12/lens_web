import * as React from "react";
import { Input } from "./input";
import { Label } from "./label";
import { cn } from "@/lib/utils";
import { isZeroDisplayValue } from "@/utils/numericInput";

const FormInput = React.forwardRef(
  (
    {
      label,
      required,
      error,
      helperText,
      prefix,
      suffix,
      className,
      containerClassName,
      showCharCount,
      maxLength,
      singleLine = false,
      labelClassName,
      clearZeroOnFocus = false,
      onFocus,
      onChange,
      value,
      ...props
    },
    ref
  ) => {
    const inputId = props.id || props.name;
    const hasPrefix = !!prefix;
    const hasSuffix = !!suffix;
    const currentLength = value?.toString().length || 0;

    const handleFocus = (e) => {
      if (clearZeroOnFocus && isZeroDisplayValue(value)) {
        onChange?.({
          ...e,
          target: {
            name: e.target.name,
            value: "",
            type: e.target.type,
          },
        });
      }
      onFocus?.(e);
    };

    return (
      <div className={cn("space-y-1.5", containerClassName)}>
        <div className={`flex gap-2 ${singleLine ? "items-center" : "flex-col justify-between"}`}>
          {label && (
            <Label
              htmlFor={inputId}
              className={cn("text-xs min-w-[60px] w-[180px]", labelClassName)}
            >
              {label}{required && <span className="text-red-500"> *</span>}
            </Label>
          )}

          <div className="relative w-full">
            {prefix && (
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                {prefix}
              </span>
            )}
            <Input
              ref={ref}
              id={inputId}
              autoComplete="off"
              maxLength={maxLength}
              value={value}
              onChange={onChange}
              onFocus={handleFocus}
              className={cn(
                " h-8 text-sm",
                hasPrefix && "pl-12",
                hasSuffix && "pr-12",
                error && "border-destructive",
                className
              )}
              {...props}
            />
            {suffix && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                {suffix}
              </span>
            )}
          </div>
        </div>
        {/* Error Message */}
        {error && <p className="text-xs text-destructive">{error}</p>}

        {/* Helper Text or Character Count */}
        {!error && (helperText || (showCharCount && maxLength)) && (
          <p className="text-xs text-muted-foreground">
            {showCharCount && maxLength
              ? `${currentLength}/${maxLength} ${props.type === "tel" ? "digits" : "characters"
              }`
              : helperText}
          </p>
        )}
      </div>
    );
  }
);

FormInput.displayName = "FormInput";

export { FormInput };
