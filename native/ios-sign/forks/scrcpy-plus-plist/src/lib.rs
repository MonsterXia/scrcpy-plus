// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Scrcpy Plus contributors

//! Property list literals and XML for the two local signer dependencies.
//! The wire format distinguishes byte buffers from arrays, including empty ones.

pub use plist::{Dictionary, Value};

pub trait PlistConvertible {
    fn into_value(self) -> Value;
}

macro_rules! scalar {
    ($($ty:ty),+) => {
        $(impl PlistConvertible for $ty {
            fn into_value(self) -> Value {
                self.into()
            }
        })+
    };
}

scalar!(
    Value,
    Dictionary,
    Vec<Value>,
    String,
    &str,
    bool,
    i8,
    i16,
    i32,
    i64,
    u8,
    u16,
    u32,
    u64,
    f32,
    f64
);

impl PlistConvertible for &String {
    fn into_value(self) -> Value {
        Value::String(self.clone())
    }
}

impl PlistConvertible for Vec<u8> {
    fn into_value(self) -> Value {
        Value::Data(self)
    }
}

impl PlistConvertible for &[u8] {
    fn into_value(self) -> Value {
        Value::Data(self.to_vec())
    }
}

impl PlistConvertible for Vec<String> {
    fn into_value(self) -> Value {
        Value::Array(self.into_iter().map(Value::String).collect())
    }
}

impl PlistConvertible for Vec<&str> {
    fn into_value(self) -> Value {
        Value::Array(self.into_iter().map(Value::from).collect())
    }
}

pub trait PlistExt {
    fn get_by(&self, key: &str) -> Option<&Value>;
}

impl PlistExt for Value {
    fn get_by(&self, key: &str) -> Option<&Value> {
        self.as_dictionary()?.get(key)
    }
}

impl PlistExt for Dictionary {
    fn get_by(&self, key: &str) -> Option<&Value> {
        self.get(key)
    }
}

pub fn merge(target: &mut Dictionary, fields: impl PlistConvertible) {
    let Value::Dictionary(fields) = fields.into_value() else {
        panic!("expected dictionary options")
    };
    target.extend(fields);
}

// Call sites use string keys, optional fields (:?) and ordered dictionary
// overlays (:< or :<?). Append a separator so the last field follows the
// same rules regardless of a trailing comma.
#[macro_export]
macro_rules! plist {
    (dict {}) => { $crate::Dictionary::new() };
    (dict { $($entries:tt)+ }) => {{
        let mut fields = $crate::Dictionary::new();
        $crate::plist!(@fields fields; $($entries)+ ,);
        fields
    }};
    (@fields $d:ident; $(,)?) => {};
    (@fields $d:ident; :<? $extra:expr, $($tail:tt)*) => {
        if let Some(extra) = $extra {
            $crate::merge(&mut $d, extra);
        }
        $crate::plist!(@fields $d; $($tail)*);
    };
    (@fields $d:ident; :< $extra:expr, $($tail:tt)*) => {
        $crate::merge(&mut $d, $extra);
        $crate::plist!(@fields $d; $($tail)*);
    };
    (@fields $d:ident; $key:literal :? $opt:expr, $($tail:tt)*) => {
        if let Some(value) = $opt {
            $d.insert($key.into(), $crate::PlistConvertible::into_value(value));
        }
        $crate::plist!(@fields $d; $($tail)*);
    };
    (@fields $d:ident; $key:literal : { $($inner:tt)* }, $($tail:tt)*) => {
        $d.insert($key.into(), $crate::plist!({ $($inner)* }));
        $crate::plist!(@fields $d; $($tail)*);
    };
    (@fields $d:ident; $key:literal : [ $($inner:tt)* ], $($tail:tt)*) => {
        $d.insert($key.into(), $crate::plist!([ $($inner)* ]));
        $crate::plist!(@fields $d; $($tail)*);
    };
    (@fields $d:ident; $key:literal : $value:expr, $($tail:tt)*) => {
        $d.insert($key.into(), $crate::PlistConvertible::into_value($value));
        $crate::plist!(@fields $d; $($tail)*);
    };
    ({ $($inner:tt)* }) => { $crate::Value::Dictionary($crate::plist!(dict { $($inner)* })) };
    (array [ $($value:expr),* $(,)? ]) => { vec![$($crate::PlistConvertible::into_value($value)),*] };
    ([ $($inner:tt)* ]) => { $crate::Value::Array($crate::plist!(array [ $($inner)* ])) };
    ($value:expr) => { $crate::PlistConvertible::into_value($value) };
}

pub fn plist_to_xml_bytes(fields: &Dictionary) -> Vec<u8> {
    let mut bytes = Vec::new();
    plist::to_writer_xml(&mut bytes, fields).expect("invalid XML property list");
    bytes
}

pub fn plist_to_xml_string(fields: &Dictionary) -> String {
    String::from_utf8(plist_to_xml_bytes(fields)).expect("plist writer must emit UTF-8")
}

pub fn pretty_print_dictionary(fields: &Dictionary) -> String {
    format!("<dictionary: {} entries>", fields.len())
}

pub fn pretty_print_plist(value: &Value) -> String {
    match value {
        Value::Dictionary(fields) => pretty_print_dictionary(fields),
        Value::Array(items) => format!("<array: {} entries>", items.len()),
        Value::Data(bytes) => format!("<data: {} bytes>", bytes.len()),
        _ => "<plist value>".to_owned(),
    }
}
