import { App, PluginSettingTab, Setting } from "obsidian";
import type ReadMorePlugin from "./main";

export interface ReadMoreSettings {
	visibleLines: number;
	showFade: boolean;
	showLabel: boolean;
	foldedLabel: string;
	openLabel: string;
	clickToOpen: boolean;
}

export const DEFAULT_SETTINGS: ReadMoreSettings = {
	visibleLines: 3,
	showFade: true,
	showLabel: true,
	foldedLabel: "Read more",
	openLabel: "Show less",
	clickToOpen: true,
};

export function clampVisibleLines(value: unknown, fallback = DEFAULT_SETTINGS.visibleLines): number {
	const number = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(number)) return fallback;
	return Math.min(20, Math.max(1, Math.round(number)));
}

export function normalizeSettings(data: Partial<ReadMoreSettings> | null | undefined): ReadMoreSettings {
	const merged: ReadMoreSettings = { ...DEFAULT_SETTINGS, ...(data ?? {}) };
	merged.visibleLines = clampVisibleLines(merged.visibleLines);
	if (typeof merged.foldedLabel !== "string") merged.foldedLabel = DEFAULT_SETTINGS.foldedLabel;
	if (typeof merged.openLabel !== "string") merged.openLabel = DEFAULT_SETTINGS.openLabel;
	merged.showFade = merged.showFade !== false;
	merged.showLabel = merged.showLabel !== false;
	merged.clickToOpen = merged.clickToOpen !== false;
	return merged;
}

export function foldedText(settings: ReadMoreSettings): string {
	const label = settings.foldedLabel.trim();
	return label || DEFAULT_SETTINGS.foldedLabel;
}

export function openText(settings: ReadMoreSettings): string {
	const label = settings.openLabel.trim();
	return label || DEFAULT_SETTINGS.openLabel;
}

export class ReadMoreSettingTab extends PluginSettingTab {
	constructor(app: App, private readonly plugin: ReadMorePlugin) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Visible lines")
			.setDesc("How many lines stay visible while a passage is folded.")
			.addSlider((slider) => slider
				.setLimits(1, 20, 1)
				.setValue(this.plugin.settings.visibleLines)
				.setDynamicTooltip()
				.onChange(async (value) => {
					this.plugin.settings.visibleLines = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Show a fade when folded")
			.setDesc("Fade the last visible line so the passage does not look finished.")
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.showFade)
				.onChange(async (value) => {
					this.plugin.settings.showFade = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Show the label")
			.setDesc("Show a short label under a passage that has more text hidden.")
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.showLabel)
				.onChange(async (value) => {
					this.plugin.settings.showLabel = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Folded label")
			.setDesc("The label under a folded passage.")
			.addText((text) => text
				.setPlaceholder(DEFAULT_SETTINGS.foldedLabel)
				.setValue(this.plugin.settings.foldedLabel)
				.onChange(async (value) => {
					this.plugin.settings.foldedLabel = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Open label")
			.setDesc("The label under an open passage.")
			.addText((text) => text
				.setPlaceholder(DEFAULT_SETTINGS.openLabel)
				.setValue(this.plugin.settings.openLabel)
				.onChange(async (value) => {
					this.plugin.settings.openLabel = value;
					await this.plugin.saveSettings();
				}));

		new Setting(containerEl)
			.setName("Open by clicking the passage")
			.setDesc("Click a folded passage to open it. Turn this off to use the command only.")
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.clickToOpen)
				.onChange(async (value) => {
					this.plugin.settings.clickToOpen = value;
					await this.plugin.saveSettings();
				}));
	}
}
