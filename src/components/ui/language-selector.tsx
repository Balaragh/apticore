import { useState, useRef, useEffect } from 'react';
import { Languages, Check, ChevronDown } from 'lucide-react';
import { useLanguage, type SupportedLanguage, SUPPORTED_LANGUAGES } from '@/contexts/language-context';

export interface LanguageSelectorProps {
  variant?: 'header' | 'compact' | 'cards' | 'segmented';
  className?: string;
  onLanguageChange?: (lang: SupportedLanguage) => void;
}

export function LanguageSelector({
  variant = 'header',
  className = '',
  onLanguageChange,
}: LanguageSelectorProps) {
  const { language, setLanguage } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const handleSelect = (code: SupportedLanguage) => {
    setLanguage(code);
    onLanguageChange?.(code);
    setIsOpen(false);
  };

  const currentOption = SUPPORTED_LANGUAGES.find((l) => l.code === language) || SUPPORTED_LANGUAGES[0];

  // Variant: Segmented Toggle Buttons
  if (variant === 'segmented') {
    return (
      <div className={`inline-flex items-center rounded-xl bg-[#F1F0EC] p-1 border border-[#E5E5E5] ${className}`}>
        {SUPPORTED_LANGUAGES.map((item) => {
          const isActive = item.code === language;
          return (
            <button
              key={item.code}
              type="button"
              onClick={() => handleSelect(item.code)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'bg-white text-[#1D1D1D] shadow-xs border border-[#E5E5E5]'
                  : 'text-[#6B6B6B] hover:text-[#1D1D1D]'
              }`}
            >
              <span>{item.nativeName}</span>
              {isActive && <span className="w-1.5 h-1.5 rounded-full bg-[#A5AD91]" />}
            </button>
          );
        })}
      </div>
    );
  }

  // Variant: Selectable Cards (Ideal for Settings Page)
  if (variant === 'cards') {
    return (
      <div className={`grid grid-cols-1 sm:grid-cols-3 gap-3 ${className}`}>
        {SUPPORTED_LANGUAGES.map((item) => {
          const isSelected = item.code === language;
          return (
            <button
              key={item.code}
              type="button"
              onClick={() => handleSelect(item.code)}
              className={`p-4 rounded-xl border text-left transition-all relative cursor-pointer ${
                isSelected
                  ? 'bg-[#F1F0EC] border-[#1D1D1D] ring-1 ring-[#1D1D1D]/15'
                  : 'bg-white border-[#E5E5E5] hover:bg-[#F7F6F2]'
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-sm font-semibold text-[#1D1D1D]">{item.nativeName}</span>
                {isSelected && (
                  <span className="w-5 h-5 rounded-full bg-[#1D1D1D] text-white flex items-center justify-center shrink-0">
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B6B6B]">{item.name}</p>
              <span className="mt-2 inline-block font-mono text-[10px] text-[#1D1D1D] font-medium bg-[#F7F6F2] border border-[#E5E5E5] px-2 py-0.5 rounded">
                {item.localeCode}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  // Variant: Header Dropdown / Compact Dropdown
  return (
    <div className={`relative inline-block text-left ${className}`} ref={containerRef}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#E5E5E5] bg-white hover:bg-[#F7F6F2] text-xs font-medium text-[#1D1D1D] transition-all focus:outline-none focus:ring-2 focus:ring-[#1D1D1D]/15 cursor-pointer"
        aria-expanded={isOpen}
        aria-haspopup="true"
        title="Switch language (English, தமிழ், हिन्दी)"
      >
        <Languages size={15} className="text-[#1D1D1D] shrink-0" />
        <span className={variant === 'compact' ? 'hidden sm:inline' : 'inline'}>
          {currentOption.nativeName}
        </span>
        <ChevronDown
          size={13}
          className={`text-[#6B6B6B] transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-1.5 w-44 rounded-xl bg-white border border-[#E5E5E5] shadow-lg py-1 z-50">
          <div className="px-3 py-1.5 border-b border-[#E5E5E5] text-[10px] font-semibold uppercase tracking-wider text-[#929292]">
            Select Language / மொழி / भाषा
          </div>
          {SUPPORTED_LANGUAGES.map((item) => {
            const isSelected = item.code === language;
            return (
              <button
                key={item.code}
                type="button"
                onClick={() => handleSelect(item.code)}
                className={`w-full flex items-center justify-between px-3.5 py-2 text-xs text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#F1F0EC] text-[#1D1D1D] font-semibold'
                    : 'text-[#1D1D1D] hover:bg-[#F7F6F2]'
                }`}
              >
                <div>
                  <span className="block">{item.nativeName}</span>
                  <span className="text-[10px] text-[#6B6B6B] font-normal">{item.name}</span>
                </div>
                {isSelected && <Check size={14} className="text-[#A5AD91]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
