package android.util;

/** A working SparseBooleanArray for the JVM unit tests, as {@link SparseArray}. */
public class SparseBooleanArray {
    private final SparseArray<Boolean> map = new SparseArray<>();

    public SparseBooleanArray() {}

    public SparseBooleanArray(int capacity) {}

    public boolean get(int key) {
        return map.get(key, false);
    }

    public boolean get(int key, boolean otherwise) {
        return map.get(key, otherwise);
    }

    public void put(int key, boolean value) {
        map.put(key, value);
    }

    public void delete(int key) {
        map.delete(key);
    }

    public void clear() {
        map.clear();
    }

    public int size() {
        return map.size();
    }

    public int keyAt(int index) {
        return map.keyAt(index);
    }

    public boolean valueAt(int index) {
        return map.valueAt(index);
    }

    public int indexOfKey(int key) {
        return map.indexOfKey(key);
    }
}
