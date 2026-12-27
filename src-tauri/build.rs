fn main() {
    let mut attributes = tauri_build::Attributes::new();
    // Tauri needs version 6 of the Windows controls, which a program asks for in its
    // manifest. Tauri only adds one to the app, and without it the test program cannot
    // start. So the linker adds the same manifest to both.
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        let dir = std::env::var("CARGO_MANIFEST_DIR").unwrap();
        println!("cargo:rerun-if-changed=windows-app-manifest.xml");
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTINPUT:{dir}\\windows-app-manifest.xml");
    }
    tauri_build::try_build(attributes).expect("failed to run tauri-build");
}
