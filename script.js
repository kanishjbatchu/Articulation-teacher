// script.js
document.addEventListener('DOMContentLoaded', () => {
    const wordInput = document.getElementById('word-input');
    const searchBtn = document.getElementById('search-btn');
    const errorMessage = document.getElementById('error-message');
    const resultContainer = document.getElementById('result-container');
    const loading = document.getElementById('loading');

    const resultWord = document.getElementById('result-word');
    const resultPronunciation = document.getElementById('result-pronunciation');
    const playAudioBtn = document.getElementById('play-audio-btn');

    const arpabetMap = {
        'AA': 'ah', 'AE': 'a', 'AH': 'uh', 'AO': 'aw', 'AW': 'ow',
        'AY': 'eye', 'B': 'b', 'CH': 'ch', 'D': 'd', 'DH': 'th',
        'EH': 'e', 'ER': 'er', 'EY': 'ay', 'F': 'f', 'G': 'g',
        'HH': 'h', 'IH': 'ih', 'IY': 'ee', 'JH': 'j', 'K': 'k',
        'L': 'l', 'M': 'm', 'N': 'n', 'NG': 'ng', 'OW': 'oh',
        'OY': 'oy', 'P': 'p', 'R': 'r', 'S': 's', 'SH': 'sh',
        'T': 't', 'TH': 'th', 'UH': 'uu', 'UW': 'oo', 'V': 'v',
        'W': 'w', 'Y': 'y', 'Z': 'z', 'ZH': 'zh'
    };

    const formatArpabet = (arpabetStr) => {
        const phonemes = arpabetStr.split(' ').filter(Boolean);
        let syllables = [];
        let currentSyllable = [];

        for (let i = 0; i < phonemes.length; i++) {
            const p = phonemes[i];
            currentSyllable.push(p);

            // If it's a vowel, find the next syllable boundary
            if (/[0-9]/.test(p)) {
                let nextVowelIdx = -1;
                for (let j = i + 1; j < phonemes.length; j++) {
                    if (/[0-9]/.test(phonemes[j])) {
                        nextVowelIdx = j;
                        break;
                    }
                }

                if (nextVowelIdx !== -1) {
                    const consonantsBetween = nextVowelIdx - i - 1;
                    if (consonantsBetween === 0 || consonantsBetween === 1) {
                        syllables.push([...currentSyllable]);
                        currentSyllable = [];
                    } else {
                        // V C C V -> First C goes to current syllable
                        currentSyllable.push(phonemes[i + 1]);
                        syllables.push([...currentSyllable]);
                        currentSyllable = [];
                        i++; // Skip the consonant we just consumed
                    }
                }
            }
        }
        
        if (currentSyllable.length > 0) {
            if (syllables.length > 0 && !currentSyllable.some(p => /[0-9]/.test(p))) {
                syllables[syllables.length - 1].push(...currentSyllable);
            } else {
                syllables.push(currentSyllable);
            }
        }

        return '/' + syllables.map(syl => {
            return syl.map((p, idx) => {
                const key = p.replace(/[0-9]/g, '');
                let mapped = arpabetMap[key] || key.toLowerCase();
                // Special mapping logic for enhanced natural reading
                if (key === 'AY' && idx === syl.length - 1) mapped = 'y'; // e.g. M AY -> my
                if (key === 'OW' && idx === syl.length - 1) mapped = 'oe'; // e.g. T OW -> toe
                return mapped;
            }).join('');
        }).join('-') + '/';
    };
    const definitionsContainer = document.getElementById('definitions-container');
    const speedSlider = document.getElementById('speed-slider');
    const speedValue = document.getElementById('speed-value');

    let currentAudioUrl = null;
    let audio = null;
    let currentWordToSpeak = null;

    // Handle speed slider changes
    speedSlider.addEventListener('input', () => {
        speedValue.textContent = parseFloat(speedSlider.value).toFixed(1) + 'x';
        if (audio && !audio.paused) {
            audio.playbackRate = parseFloat(speedSlider.value);
        }
    });


    // Handle Search
    const performSearch = async () => {
        const query = wordInput.value.trim();

        if (!query) return;

        hideError();
        resultContainer.classList.add('hidden');
        loading.classList.remove('hidden');
        currentAudioUrl = null;

        const words = query.split(/\s+/);

        try {
            const promises = words.map(async (w) => {
                let dictData = null;
                try {
                    const response = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w)}`);
                    if (response.ok) {
                        dictData = await response.json();
                    }
                } catch (e) {
                    console.error('Dict API error:', e);
                }

                let readablePron = null;
                try {
                    const dmRes = await fetch(`https://api.datamuse.com/words?sp=${encodeURIComponent(w)}&md=r&max=1`);
                    if (dmRes.ok) {
                        const dmData = await dmRes.json();
                        if (dmData.length > 0 && dmData[0].tags && dmData[0].word.toLowerCase() === w.toLowerCase()) {
                            const pronTag = dmData[0].tags.find(t => t.startsWith('pron:'));
                            if (pronTag) {
                                readablePron = formatArpabet(pronTag.substring(5).trim());
                            }
                        }
                    }
                } catch (e) {
                    console.error('Datamuse API error:', e);
                }

                if (!dictData || dictData.length === 0) {
                    return [{ 
                        word: w, 
                        phonetics: [{ text: readablePron || `/${w.toLowerCase()}/` }], 
                        meanings: [], 
                        isNotFound: true 
                    }];
                } else {
                    if (readablePron) {
                        dictData.forEach(entry => {
                            if (entry.phonetics) {
                                entry.phonetics.forEach(p => {
                                    if (p.text) p.text = readablePron;
                                });
                            }
                            if (entry.phonetic) {
                                entry.phonetic = readablePron;
                            }
                        });
                    }
                    return dictData;
                }
            });

            const allData = await Promise.all(promises);
            
            const notFoundWords = allData.flat().filter(e => e.isNotFound);
            
            if (words.length === 1 && notFoundWords.length === 1) {
                let validSuggestions = [];
                try {
                    const sugResponse = await fetch(`https://api.datamuse.com/words?sp=${encodeURIComponent(query)}&max=5`);
                    if (sugResponse.ok) {
                        const suggestions = await sugResponse.json();
                        validSuggestions = suggestions.map(s => s.word).filter(w => w.toLowerCase() !== query.toLowerCase());
                    }
                } catch (e) {
                    console.error('Error fetching suggestions:', e);
                }
                
                displayResult(allData, query);
                
                if (validSuggestions.length > 0) {
                    showSuggestions(validSuggestions);
                } else {
                    showError("No dictionary definition found. You can still listen to the pronunciation.");
                }
                return;
            } else if (words.length > 1 && notFoundWords.length > 0) {
                // If a sentence has an unknown word, just show an info message but still display the rest
                showError("Some words were not found in the dictionary, but you can still hear the pronunciation.");
            }

            displayResult(allData, query);
        } catch (error) {
            showError(error.message || 'Failed to fetch data. Please check your internet connection.');
            console.error(error);
        } finally {
            loading.classList.add('hidden');
        }
    };

    searchBtn.addEventListener('click', performSearch);
    wordInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            performSearch();
        }
    });

    const displayResult = (allData, searchedQuery) => {
        resultWord.textContent = searchedQuery;
        currentWordToSpeak = searchedQuery;
        
        let finalPronunciationText = [];
        let firstUsAudioUrl = null;

        definitionsContainer.innerHTML = '';

        allData.forEach((wordEntries) => {
            let wordPronunciation = '';
            let wordAudioUrl = null;

            for (const singleEntry of wordEntries) {
                if (singleEntry.phonetics && singleEntry.phonetics.length > 0) {
                    for (const phonetic of singleEntry.phonetics) {
                        const hasUsAudio = phonetic.audio && (phonetic.audio.includes('-us.mp3') || phonetic.audio.includes('us'));
                        const hasUsText = phonetic.text && phonetic.text.includes('US');
                        
                        if (phonetic.text && (!wordPronunciation || hasUsText || hasUsAudio)) {
                            wordPronunciation = phonetic.text;
                        }
                        if (phonetic.audio && phonetic.audio.trim() !== '' && (!wordAudioUrl || hasUsAudio)) {
                            wordAudioUrl = phonetic.audio;
                        }
                    }
                }
                if (!wordPronunciation && singleEntry.phonetic) {
                    wordPronunciation = singleEntry.phonetic;
                }
            }

            if (!wordPronunciation && wordEntries[0] && wordEntries[0].word) {
                wordPronunciation = `/${wordEntries[0].word.toLowerCase()}/`;
            }

            if (wordPronunciation) {
                finalPronunciationText.push(wordPronunciation);
            }

            if (wordAudioUrl && !firstUsAudioUrl) {
                firstUsAudioUrl = wordAudioUrl;
            }

            const entry = wordEntries[0];
            if (entry && !entry.isNotFound) {
                const wordSection = document.createElement('div');
                wordSection.className = 'word-section';
                wordSection.style.marginBottom = '1.5rem';
                
                if (allData.length > 1) {
                    const wordTitle = document.createElement('h3');
                    wordTitle.textContent = entry.word;
                    wordTitle.style.color = 'var(--primary)';
                    wordTitle.style.marginBottom = '0.5rem';
                    wordTitle.style.textTransform = 'capitalize';
                    wordSection.appendChild(wordTitle);
                }

                if (entry.meanings && entry.meanings.length > 0) {
                    entry.meanings.forEach(meaning => {
                        const defItem = document.createElement('div');
                        defItem.className = 'definition-item';
                        
                        const pos = document.createElement('span');
                        pos.className = 'pos';
                        pos.textContent = meaning.partOfSpeech;
                        defItem.appendChild(pos);

                        if (meaning.definitions && meaning.definitions.length > 0) {
                            const defText = document.createElement('div');
                            defText.className = 'def-text';
                            const limitedDefs = meaning.definitions.slice(0, 3);
                            defText.innerHTML = `<ul>${limitedDefs.map(d => `<li>${d.definition}</li>`).join('')}</ul>`;
                            defItem.appendChild(defText);
                        }

                        wordSection.appendChild(defItem);
                    });
                }
                definitionsContainer.appendChild(wordSection);
            }
        });

        resultPronunciation.textContent = finalPronunciationText.length > 0 ? finalPronunciationText.join(' ') : 'N/A';

        if (allData.length > 1) {
            currentAudioUrl = null; // force TTS for multi-word queries
        } else {
            currentAudioUrl = firstUsAudioUrl;
        }

        playAudioBtn.style.opacity = '1';
        playAudioBtn.style.cursor = 'pointer';
        playAudioBtn.disabled = false;

        resultContainer.classList.remove('hidden');
        
        if (currentAudioUrl || currentWordToSpeak) {
            playAudio();
        }
    };

    const playAudio = () => {
        if (!currentAudioUrl && !currentWordToSpeak) return;
        
        if (audio) {
            audio.pause();
            audio.currentTime = 0;
        }

        // Cancel any ongoing TTS before speaking again
        if (window.speechSynthesis) {
            window.speechSynthesis.cancel();
        }
        
        if (currentAudioUrl) {
            audio = new Audio(currentAudioUrl);
            audio.playbackRate = parseFloat(speedSlider.value);
            audio.play().catch(e => console.log('Audio auto-play prevented by browser policy (user interaction required first)', e));
        } else if (currentWordToSpeak && window.speechSynthesis) {
            // Text-to-speech fallback
            const utterance = new SpeechSynthesisUtterance(currentWordToSpeak);
            utterance.lang = 'en-US';
            utterance.rate = parseFloat(speedSlider.value);
            window.speechSynthesis.speak(utterance);
        }
        
        // Visual feedback
        playAudioBtn.style.transform = 'scale(0.9)';
        setTimeout(() => {
            playAudioBtn.style.transform = 'scale(1)';
        }, 150);
    };

    playAudioBtn.addEventListener('click', playAudio);

    const showError = (msg) => {
        errorMessage.textContent = msg;
        errorMessage.classList.remove('hidden');
    };

    const showSuggestions = (suggestions) => {
        errorMessage.innerHTML = 'No dictionary definition found. Did you mean: ';
        suggestions.forEach((sug, index) => {
            const link = document.createElement('a');
            link.href = '#';
            link.textContent = sug;
            link.style.color = 'var(--accent)';
            link.style.textDecoration = 'underline';
            link.addEventListener('click', (e) => {
                e.preventDefault();
                wordInput.value = sug;
                performSearch();
            });
            errorMessage.appendChild(link);
            
            if (index < suggestions.length - 1) {
                errorMessage.appendChild(document.createTextNode(', '));
            }
        });
        errorMessage.appendChild(document.createTextNode('?'));
        errorMessage.classList.remove('hidden');
    };

    const hideError = () => {
        errorMessage.classList.add('hidden');
    };
});
