import { For, type JSX } from "solid-js";

export const Control = () => null;

interface ButtonProps {
	children?: JSX.Element;
	onClick?: (ev: MouseEvent) => void;
	variant?: "default" | "primary" | "ghost";
	pressed?: boolean;
	disabled?: boolean;
	title?: string;
	"aria-label"?: string;
	class?: string;
}

Control.Button = (props: ButtonProps) => {
	return (
		<button
			type="button"
			class={props.class ? `ui-btn ${props.class}` : "ui-btn"}
			data-variant={props.variant ?? "default"}
			aria-pressed={props.pressed}
			disabled={props.disabled}
			title={props.title}
			aria-label={props["aria-label"]}
			onClick={(ev) => props.onClick?.(ev)}
		>
			{props.children}
		</button>
	);
};

export interface SegmentedOption<T extends string> {
	value: T;
	label: string;
	title?: string;
}

interface SegmentedProps<T extends string> {
	options: readonly SegmentedOption<T>[];
	value: T;
	onChange: (next: T) => void;
	"aria-label": string;
	class?: string;
}

Control.Segmented = <T extends string>(props: SegmentedProps<T>) => {
	return (
		<fieldset
			aria-label={props["aria-label"]}
			class={props.class ? `ui-segmented ${props.class}` : "ui-segmented"}
		>
			<For each={props.options}>
				{(opt) => (
					<button
						type="button"
						class="ui-segmented__item"
						aria-pressed={props.value === opt.value}
						title={opt.title ?? opt.label}
						onClick={() => props.onChange(opt.value)}
					>
						{opt.label}
					</button>
				)}
			</For>
		</fieldset>
	);
};

interface InputProps {
	value: string;
	onInput: (value: string) => void;
	placeholder?: string;
	type?: "text" | "search" | "password";
	"aria-label": string;
	class?: string;
}

Control.Input = (props: InputProps) => {
	return (
		<input
			type={props.type ?? "text"}
			class={props.class ? `ui-input ${props.class}` : "ui-input"}
			value={props.value}
			placeholder={props.placeholder}
			aria-label={props["aria-label"]}
			onInput={(e) => props.onInput(e.currentTarget.value)}
		/>
	);
};
