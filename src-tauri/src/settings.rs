use std::{fs, io, path::Path};

use serde::{Deserialize, Serialize};

pub const MIN_MINUTES: u32 = 1;
pub const MAX_MINUTES: u32 = 240;
const DEFAULT_MINUTES: u32 = 20;

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub interval_minutes: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self { interval_minutes: DEFAULT_MINUTES }
    }
}

pub fn clean_minutes(minutes: f64) -> u32 {
    (minutes.round() as u32).clamp(MIN_MINUTES, MAX_MINUTES)
}

impl Settings {
    /// A missing or damaged file gives the defaults.
    pub fn load(file: &Path) -> Self {
        let saved = fs::read(file).ok().and_then(|text| serde_json::from_slice::<Self>(&text).ok());
        let settings = saved.unwrap_or_default();
        Self { interval_minutes: clean_minutes(settings.interval_minutes.into()) }
    }

    /// Writes a copy and swaps it in, so a crash cannot leave a half-written file.
    pub fn save(&self, file: &Path) -> io::Result<()> {
        if let Some(folder) = file.parent() {
            fs::create_dir_all(folder)?;
        }
        let temporary = file.with_extension("json.tmp");
        fs::write(&temporary, serde_json::to_vec_pretty(self)?)?;
        fs::rename(temporary, file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn minutes_are_always_a_whole_number_from_1_to_240() {
        for (typed, used) in [(45.0, 45), (22.4, 22), (0.0, 1), (-5.0, 1), (99999.0, 240), (f64::NAN, 1)] {
            assert_eq!(clean_minutes(typed), used);
        }
    }

    #[test]
    fn settings_survive_a_save_and_load_and_damage_gives_the_defaults() {
        let folder = std::env::temp_dir().join(format!("restyoureyes-{}", std::process::id()));
        let file = folder.join("deep").join("settings.json");
        assert_eq!(Settings::load(&file), Settings::default());

        let settings = Settings { interval_minutes: 35 };
        settings.save(&file).unwrap();
        settings.save(&file).unwrap(); // Replacing an existing file must work too.
        assert_eq!(Settings::load(&file), settings);

        for text in ["", "{\"interv", "null", "[]", "{\"intervalMinutes\":\"soon\"}", "{\"intervalMinutes\":-3}"] {
            fs::write(&file, text).unwrap();
            assert_eq!(Settings::load(&file), Settings::default(), "{text}");
        }
        fs::remove_dir_all(folder).unwrap();
    }
}
