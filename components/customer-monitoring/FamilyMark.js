function Mark({ children }) {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            {children}
        </svg>
    );
}

function Printer() {
    return (
        <Mark>
            <path d="M7 9V4.5h10V9" />
            <rect x="5" y="9" width="14" height="7.5" rx="1.6" />
            <path d="M8 16.5V19.5h8V16.5" />
        </Mark>
    );
}

function Laser() {
    return (
        <Mark>
            <rect x="7.5" y="3" width="9" height="4.5" rx="1.2" />
            <path d="M12 7.5v6" />
            <path d="M9.2 10.2L12 7.5l2.8 2.7" />
            <path d="M5 17.5h14" />
            <path d="M7.5 20.5h9" />
        </Mark>
    );
}

function UvPrinter() {
    return (
        <Mark>
            <circle cx="7.2" cy="6.2" r="2.1" />
            <path d="M7.2 2.6v1.1M7.2 8.7v1.1M3.6 6.2H4.7M9.7 6.2h1.1M4.6 3.6l.8.8M9 8l.8.8M9 3.6l-.8.8M5.4 8l-.8.8" />
            <rect x="6" y="12" width="12" height="6" rx="1.4" />
            <path d="M8.5 12V10h7" />
        </Mark>
    );
}

function Flatbed() {
    return (
        <Mark>
            <rect x="3.5" y="8" width="17" height="10" rx="1.5" />
            <path d="M8 8V5.5h5" />
            <path d="M13 4.5l3 3-4.5 4.5" />
        </Mark>
    );
}

function HeatPress() {
    return (
        <Mark>
            <rect x="4" y="3.5" width="16" height="4" rx="1.2" />
            <path d="M8 10.2c.7.9 1.4.9 2.1 0s1.4-.9 2.1 0 1.4.9 2.1 0 1.4-.9 2.1 0" />
            <rect x="4" y="14.5" width="16" height="4" rx="1.2" />
        </Mark>
    );
}

function Embroidery() {
    return (
        <Mark>
            <path d="M14.5 3.5l2 2-8.5 8.5-2.2.2.2-2.2 8.5-8.5z" />
            <path d="M9 14.5c-2.2 1.4-4 3.2-4.8 5" />
            <path d="M12.2 5.8l2 2" />
        </Mark>
    );
}

function Solvent() {
    return (
        <Mark>
            <path d="M12 3.5s4.2 4.4 4.2 7.2a4.2 4.2 0 1 1-8.4 0C7.8 7.9 12 3.5 12 3.5z" />
            <path d="M8 19.5h8" />
        </Mark>
    );
}

function Plotter() {
    return (
        <Mark>
            <path d="M4 17.5c2.2-5 4-7.5 6.2-7.5S13.2 13 16 8.5 19 5.5 20 5.5" />
            <path d="M16.2 4.2l3.6 1.1-1.5 3.4" />
            <path d="M4 20h16" />
        </Mark>
    );
}

function Shaker() {
    return (
        <Mark>
            <rect x="7" y="6" width="10" height="13" rx="1.6" />
            <path d="M10 6V4.5h4V6" />
            <path d="M3.5 9.5l2 1.2M3.5 14.5l2-1.2M20.5 9.5l-2 1.2M20.5 14.5l-2-1.2" />
        </Mark>
    );
}

function Cnc() {
    return (
        <Mark>
            <rect x="4" y="4" width="16" height="16" rx="2" />
            <circle cx="12" cy="12" r="2.3" />
            <path d="M12 7v2.3M12 14.7V17M7 12h2.3M14.7 12H17" />
        </Mark>
    );
}

function Laminator() {
    return (
        <Mark>
            <rect x="3.5" y="7" width="17" height="10" rx="5" />
            <path d="M8 12h8" />
            <path d="M7 7V5.5M17 7V5.5M7 17v1.5M17 17v1.5" />
        </Mark>
    );
}

function Traded() {
    return (
        <Mark>
            <path d="M7 8H4.5V5" />
            <path d="M4.8 8.2A7.2 7.2 0 0 1 18.5 7" />
            <path d="M17 16h2.5v3" />
            <path d="M19.2 15.8A7.2 7.2 0 0 1 5.5 17" />
        </Mark>
    );
}

function Printer3d() {
    return (
        <Mark>
            <path d="M12 3.5l7 3.5v7L12 17.5 5 14V7l7-3.5z" />
            <path d="M12 10.5l7-3.5M12 10.5L5 7M12 10.5v7" />
        </Mark>
    );
}

function Bending() {
    return (
        <Mark>
            <path d="M4 16.5h6.5c3.2 0 5-1.6 5-4.2S13.7 8 10.5 8H4" />
            <path d="M15.5 8H20M15.5 16.5H20" />
        </Mark>
    );
}

function Gear() {
    return (
        <Mark>
            <circle cx="12" cy="12" r="3" />
            <path d="M12 3.8v2.1M12 18.1v2.1M3.8 12h2.1M18.1 12h2.1M6.2 6.2l1.5 1.5M16.3 16.3l1.5 1.5M17.8 6.2l-1.5 1.5M7.7 16.3l-1.5 1.5" />
        </Mark>
    );
}

function Shirt() {
    return (
        <Mark>
            <path d="M8.5 5.5L12 7.5l3.5-2 3 2.2-1.8 3.1H16V19H8V10.8H7.3L5.5 7.7l3-2.2z" />
        </Mark>
    );
}

function Sewing() {
    return (
        <Mark>
            <path d="M6 18.5c2.5-6 4.2-8.2 6.2-8.2 1.6 0 2.3 1.2 2.3 2.6 0 2.4-2.2 3.4-4.2 2.2" />
            <path d="M14.5 12.8l3.2-7.3" />
            <path d="M16.2 4.5l2.3 1" />
        </Mark>
    );
}

function Unlisted() {
    return (
        <Mark>
            <path d="M12 4.5l7 2.2v5.4c0 3.6-2.6 6.2-7 7.9-4.4-1.7-7-4.3-7-7.9V6.7l7-2.2z" />
            <path d="M12 9v4.2" />
            <path d="M12 16.2h.01" />
        </Mark>
    );
}

const FAMILIES = {
    Printer: ["sky", Printer],
    Laser: ["amber", Laser],
    "UV printer": ["violet", UvPrinter],
    "Flatbed cutter": ["teal", Flatbed],
    "Heat press": ["orange", HeatPress],
    Embroidery: ["pink", Embroidery],
    "Solvent printer": ["cyan", Solvent],
    "Cutter plotter": ["lime", Plotter],
    "DTF shaker": ["indigo", Shaker],
    "CNC router": ["slate", Cnc],
    Laminator: ["blue", Laminator],
    "Traded machine": ["gold", Traded],
    "3D printer": ["purple", Printer3d],
    "Bending machine": ["stone", Bending],
    "Other machine": ["gray", Gear],
    "Garment machine": ["rose", Shirt],
    "Sewing machine": ["fuchsia", Sewing],
    "Not on the machine list": ["muted", Unlisted],
};

export function FamilyMark({ family, compact = false }) {
    const [tone, Icon] = FAMILIES[family] || FAMILIES["Other machine"];
    return (
        <span className={`cm-family-mark is-${tone}${compact ? " is-compact" : ""}`}>
            <Icon />
        </span>
    );
}

export function OpenCustomerIcon() {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <circle cx="12" cy="8" r="3" />
            <path d="M5.5 19.2c.9-3 3.1-4.5 6.5-4.5s5.6 1.5 6.5 4.5" />
        </svg>
    );
}

export function CloseIcon() {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
            <path d="M7 7l10 10M17 7L7 17" />
        </svg>
    );
}

export function ChevronIcon() {
    return (
        <svg className="cm-family-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M6 9.5L12 15.5 18 9.5" />
        </svg>
    );
}

export function GapIcon() {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="7" />
            <path d="M8.5 12h7" />
        </svg>
    );
}

export function CheckIcon() {
    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="M5 12.5l4.2 4.2L19 7.2" />
        </svg>
    );
}
